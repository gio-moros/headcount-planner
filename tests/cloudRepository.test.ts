import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { User } from '@supabase/supabase-js';
import { emptyInputs } from '../src/domain/sample';
import { ENGINE_VERSION } from '../src/domain/versions';
import type { Scenario } from '../src/domain/types';

// Exercise actual SDK response decoding with a synthetic transport, never a live endpoint.
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async () => null,
    setItem: async () => {},
    removeItem: async () => {},
  },
}));
type Cloud = typeof import('../src/data/supabase');
let repo: InstanceType<Cloud['CloudRepository']>;
let client: NonNullable<Cloud['supabase']>;
const fetchResponse = vi.fn<typeof fetch>();
const user: User = {
  id: 'actor',
  aud: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2027-01-01',
};
const inputs = emptyInputs('2027-01-01');
const source: Scenario = {
  id: 'base',
  workspaceId: 'org',
  revision: 4,
  kind: 'plan',
  name: 'Base',
  inputs,
  createdAt: '2027-01-01',
  updatedAt: '2027-01-01',
};
const saved = {
  id: source.id,
  workspace_id: 'org',
  revision: 5,
  kind: 'plan',
  name: 'Saved',
  inputs,
  created_at: source.createdAt,
  updated_at: '2027-02-01',
};
const members = [{ workspace_id: 'org', role: 'owner', workspaces: { name: 'Organization' } }];
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const failure = { message: 'Backend request failed', code: 'P0001' };
beforeAll(async () => {
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_URL', 'https://planner.invalid');
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY', 'synthetic-local-fixture');
  vi.stubGlobal('fetch', fetchResponse);
  const cloud = await import('../src/data/supabase');
  client = cloud.supabase!;
  repo = new cloud.CloudRepository();
  await client.auth.getSession();
});
beforeEach(() => {
  fetchResponse.mockReset();
  vi.spyOn(client.auth, 'getUser').mockResolvedValue({ data: { user }, error: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(() => {
  client?.auth.stopAutoRefresh();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it('surfaces failed identity checks without requesting any plan data', async () => {
  const getUser = vi.mocked(client.auth.getUser);
  getUser.mockResolvedValueOnce({
    data: { user: null },
    error: new Error('Sign-in expired'),
  } as never);
  await expect(repo.list()).rejects.toThrow('Sign-in expired');
  getUser.mockResolvedValueOnce({ data: { user: null }, error: null } as never);
  await expect(repo.list()).rejects.toThrow('Sign in to open your workspace');
  expect(fetchResponse).not.toHaveBeenCalled();
});
it('distinguishes expired access, missing membership and a failed role lookup', async () => {
  const read = () => repo.memberRole('org', 'actor', new AbortController().signal);
  for (const status of [401, 403]) {
    fetchResponse.mockResolvedValueOnce(response(failure, status));
    expect(await read()).toBeNull();
  }
  fetchResponse.mockResolvedValueOnce(response(failure, 400));
  await expect(read()).rejects.toThrow('Backend request failed');
  fetchResponse.mockResolvedValueOnce(response([]));
  expect(await read()).toBeNull();
  fetchResponse.mockResolvedValueOnce(response([{ role: 'editor' }]));
  expect(await read()).toBe('editor');
});
it('propagates membership, scenario and audit errors instead of inventing a blank workspace', async () => {
  fetchResponse.mockResolvedValueOnce(response(failure, 400));
  await expect(repo.list()).rejects.toThrow('Backend request failed');
  fetchResponse
    .mockResolvedValueOnce(response(members))
    .mockResolvedValueOnce(response(failure, 400));
  await expect(repo.list('org')).rejects.toThrow('Backend request failed');
  fetchResponse.mockResolvedValueOnce(response(failure, 400));
  await expect(repo.audit('org')).rejects.toThrow('Backend request failed');
});
it('loads the selected workspace and maps the revision and audit actor exactly', async () => {
  fetchResponse.mockResolvedValueOnce(response(members)).mockResolvedValueOnce(response([saved]));
  const listed = await repo.list('org');
  expect(listed.scenarios[0]).toMatchObject({
    name: 'Saved',
    workspaceId: 'org',
    revision: 5,
    snapshotEngineVersion: null,
  });
  fetchResponse.mockResolvedValueOnce(
    response([
      {
        id: 'entry',
        actor: 'actor',
        revision: 5,
        at: '2027-02-01',
        action: 'Updated',
        scenario_id: 'base',
      },
    ]),
  );
  expect(await repo.audit('org')).toEqual([
    {
      id: 'entry',
      actor: 'actor',
      revision: 5,
      at: '2027-02-01',
      action: 'Updated',
      scenarioId: 'base',
    },
  ]);
});
it('does not load a scenario returned for another workspace', async () => {
  fetchResponse
    .mockResolvedValueOnce(response(members))
    .mockResolvedValueOnce(response([{ ...saved, workspace_id: 'other' }]));
  await expect(repo.list('org')).rejects.toThrow(/workspace/i);
});
it.each([401, 403])(
  'treats HTTP %i writes as access loss even without a database error code',
  async (status) => {
    fetchResponse.mockResolvedValueOnce(response({ message: 'Access unavailable' }, status));
    await expect(repo.save(source, inputs)).rejects.toThrow('Not authorized');
  },
);
it.each([
  ['wrong workspace', { workspace_id: 'other' }],
  ['wrong scenario', { id: 'other' }],
  ['unchanged revision', { revision: 4 }],
  ['wrong plan kind', { kind: 'snapshot' }],
] as const)('rejects a successful response with the %s', async (_, override) => {
  fetchResponse.mockResolvedValueOnce(response({ ...saved, ...override }));
  await expect(repo.save(source, inputs)).rejects.toThrow(/not confirmed.*reload/i);
});
it('does not retry an uncertain write or expose transport details as a success', async () => {
  fetchResponse.mockRejectedValueOnce(new TypeError('Private transport details'));
  await expect(repo.save(source, inputs)).rejects.toThrow(/not confirmed.*reload/i);
  expect(fetchResponse).toHaveBeenCalledTimes(1);
  fetchResponse.mockResolvedValueOnce(response({ message: 'Private gateway details' }, 502));
  await expect(repo.clone(source, 'Review', true)).rejects.toThrow(/not confirmed.*reload/i);
  expect(fetchResponse).toHaveBeenCalledTimes(2);
});
it('stops waiting for a stalled write, requests cancellation and ignores the late reply', async () => {
  vi.useFakeTimers();
  let completed!: (response: Response) => void;
  const stalled = new Promise<Response>((resolve) => {
    completed = resolve;
  });
  fetchResponse.mockReturnValueOnce(stalled);
  const result = repo.createAlternative(source, 'Alternative', inputs).then(
    () => 'success',
    (err: Error) => err.message,
  );
  await vi.advanceTimersByTimeAsync(30001);
  const signal = fetchResponse.mock.calls[0]?.[1]?.signal;
  completed(response({ ...saved, id: 'alternative', revision: 1 }));
  expect(await result).toMatch(/not confirmed.*reload/i);
  expect(signal?.aborted).toBe(true);
  expect(fetchResponse).toHaveBeenCalledTimes(1);
});
it('preserves explicit conflicts and validates new plan and snapshot acknowledgements', async () => {
  fetchResponse.mockResolvedValueOnce(response({ message: 'REVISION_CONFLICT' }, 400));
  await expect(repo.save(source, inputs)).rejects.toThrow('REVISION_CONFLICT');
  fetchResponse.mockResolvedValueOnce(response(saved));
  expect((await repo.save(source, inputs, 'Saved')).revision).toBe(5);
  fetchResponse.mockResolvedValueOnce(response({ ...saved, id: 'new', revision: 1 }));
  expect((await repo.create('org', 'New', inputs)).id).toBe('new');
  fetchResponse.mockResolvedValueOnce(
    response({
      ...saved,
      id: 'snapshot',
      kind: 'snapshot',
      revision: 1,
      snapshot_engine_version: ENGINE_VERSION,
    }),
  );
  expect((await repo.clone(source, 'Review', true)).kind).toBe('snapshot');
  fetchResponse.mockResolvedValueOnce(response({ ...saved, id: 'other', revision: 1 }));
  expect((await repo.createAlternative(source, 'Other', inputs)).id).toBe('other');
});

it('requires a snapshot to retain the calculation version of its source, including legacy reviews', async () => {
  const review = { ...source, kind: 'snapshot' as const, snapshotEngineVersion: '2.0.1' };
  const row = { ...saved, id: 'review', revision: 1, kind: 'snapshot' };
  for (const version of [null, '2.1.1']) {
    fetchResponse.mockResolvedValueOnce(response({ ...row, snapshot_engine_version: version }));
    await expect(repo.clone(review, 'Frozen copy', true)).rejects.toThrow(/not confirmed.*reload/i);
  }
  fetchResponse.mockResolvedValueOnce(response({ ...row, snapshot_engine_version: '2.0.1' }));
  expect((await repo.clone(review, 'Frozen copy', true)).snapshotEngineVersion).toBe('2.0.1');
  fetchResponse.mockResolvedValueOnce(response({ ...saved, id: source.id, revision: 1 }));
  await expect(repo.createAlternative(source, 'New', inputs)).rejects.toThrow(
    /not confirmed.*reload/i,
  );
});
it('does not mistake missing response bodies for an empty member list or empty history', async () => {
  fetchResponse.mockResolvedValueOnce(response(null));
  await expect(repo.list()).rejects.toThrow(/workspace/i);
  fetchResponse.mockResolvedValueOnce(response(null));
  await expect(repo.audit('org')).rejects.toThrow(/history/i);
  fetchResponse.mockResolvedValueOnce(response([]));
  expect(await repo.list()).toEqual({ workspaces: [], scenarios: [] });
  fetchResponse.mockResolvedValueOnce(response([]));
  expect(await repo.audit('org')).toEqual([]);
});

it('opens editable duplicates under the current engine without inheriting an old review version', async () => {
  const review = { ...source, kind: 'snapshot' as const, snapshotEngineVersion: '2.0.0' };
  fetchResponse.mockResolvedValueOnce(
    response({ ...saved, id: 'new-plan', revision: 1, snapshot_engine_version: null }),
  );
  const editable = await repo.clone(review, 'New', false);
  expect(editable).toMatchObject({ kind: 'plan', revision: 1, snapshotEngineVersion: null });
  const body = JSON.parse(String(fetchResponse.mock.calls[0]![1]?.body));
  expect(body).toMatchObject({
    as_snapshot: false,
    source_id: review.id,
    expected_revision: review.revision,
  });
});
it('does not initialize a shared client for the local demo', async () => {
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY', '');
  vi.resetModules();
  try {
    expect((await import('../src/data/supabase')).supabase).toBeNull();
    expect(fetchResponse).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
