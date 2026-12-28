import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from '../../scripts/local-supabase.mjs';
import { emptyInputs, newPosition } from '../../src/domain/sample';
import {
  calculateForecast,
  calculateScenarioForecast,
  ENGINE_VERSION,
  LEGACY_ENGINE_VERSION,
  PREVIOUS_ENGINE_VERSION,
} from '../../src/domain/forecast';
import { buildForecastWorkbook } from '../../src/domain/transfers';
import Excel from 'exceljs';
import { insertHistoricalReview } from './historicalFixture';

// Replace the platform storage driver only. Auth, repository queries and RPCs use local Supabase.
vi.mock('@react-native-async-storage/async-storage', () => {
  const values = new Map<string, string>();
  return {
    default: {
      getItem: async (key: string) => values.get(key) ?? null,
      setItem: async (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: async (key: string) => {
        values.delete(key);
      },
    },
  };
});
const config = localSupabase();
const admin = createClient(config.url, config.serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
type CloudModule = typeof import('../../src/data/supabase');
let client: NonNullable<CloudModule['supabase']>;
let repo: InstanceType<CloudModule['CloudRepository']>;
const users: { id: string; email: string; password: string }[] = [];
const workspaces: string[] = [];

function financialInputs() {
  const inputs = emptyInputs('2027-01-01');
  inputs.assumptions.horizonMonths = 3;
  inputs.teams = [
    {
      id: 'team',
      name: 'API',
      description: '',
      color: '#123456',
      availability: 0.5,
      archived: false,
    },
  ];
  inputs.positions = [
    {
      ...newPosition('team', '2027-01-01'),
      id: 'seat',
      status: 'current',
      annualSalary: 120000,
      employerPercent: 20,
      rampDays: 0,
    },
  ];
  return inputs;
}

async function signIn(index: number) {
  const user = users[index]!;
  const { error } = await client.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  if (error) throw error;
}
beforeAll(async () => {
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_URL', config.url);
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY', config.anonKey);
  const cloud = await import('../../src/data/supabase');
  client = cloud.supabase!;
  repo = new cloud.CloudRepository();
  for (const role of ['owner', 'viewer']) {
    const email = `adapter-${role}-${randomUUID()}@example.test`;
    const password = randomUUID();
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error) throw error;
    users.push({ id: data.user.id, email, password });
  }
  await signIn(0);
  for (const name of ['Adapter workspace A', 'Adapter workspace B']) {
    const { data, error } = await client.rpc('create_workspace', {
      workspace_name: name,
      initial_inputs: emptyInputs('2027-01-01'),
    });
    if (error) throw error;
    workspaces.push(data);
  }
});
afterAll(async () => {
  await client?.auth.signOut();
  client?.auth.stopAutoRefresh();
  for (const id of workspaces) {
    const { error } = await admin.from('workspaces').delete().eq('id', id);
    if (error) throw error;
  }
  for (const user of users) {
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;
  }
  vi.unstubAllEnvs();
});

describe('the application CloudRepository against real local Supabase', () => {
  it('round-trips financial inputs, independent alternatives, snapshots, revisions and audit history', async () => {
    await signIn(0);
    const loaded = await repo.list(workspaces[0]);
    expect(loaded.workspaces.map((workspace) => workspace.id)).toEqual(
      expect.arrayContaining(workspaces.slice(0, 2)),
    );
    expect(loaded.scenarios).toHaveLength(1);
    expect(loaded.scenarios[0]!.workspaceId).toBe(workspaces[0]);
    const baseline = loaded.scenarios[0]!;
    const inputs = financialInputs();
    const saved = await repo.save(baseline, inputs, 'Financial baseline');
    expect(saved.revision).toBe(2);
    expect(saved.inputs).toEqual(inputs);
    expect(calculateForecast(saved.inputs).monthlyCosts.map((month) => month.total)).toEqual([
      12000, 12000, 12000,
    ]);
    await expect(repo.save(baseline, inputs, 'Stale')).rejects.toThrow('REVISION_CONFLICT');
    const snapshot = await repo.clone(saved, 'Leadership review', true);
    expect(snapshot.snapshotEngineVersion).toBe(ENGINE_VERSION);
    await expect(repo.save(snapshot, inputs)).rejects.toThrow('immutable');
    const duplicate = await repo.clone(saved, 'Independent copy', false);
    const changed = structuredClone(inputs);
    changed.positions[0]!.annualSalary = 240000;
    const alternative = await repo.createAlternative(saved, 'Higher investment', changed);
    expect(calculateForecast(alternative.inputs).monthlyCosts.at(-1)!.cumulative).toBe(72000);
    const blank = await repo.create(workspaces[1]!, 'Empty alternative', emptyInputs('2027-01-01'));
    expect((await repo.list(workspaces[1])).scenarios.map((scenario) => scenario.id)).toContain(
      blank.id,
    );
    const reloaded = await repo.list(workspaces[0]);
    expect(reloaded.scenarios).toHaveLength(4);
    for (const id of [saved.id, snapshot.id, duplicate.id]) {
      expect(
        reloaded.scenarios.find((scenario) => scenario.id === id)!.inputs.positions[0]!
          .annualSalary,
      ).toBe(120000);
    }
    const audit = await repo.audit(workspaces[0]!);
    expect(
      audit.some(
        (entry) =>
          entry.scenarioId === saved.id && entry.revision === 2 && entry.actor === users[0]!.id,
      ),
    ).toBe(true);
    expect(audit.some((entry) => entry.scenarioId === snapshot.id)).toBe(true);
  });

  it('pins review versions transactionally and keeps legacy review copies reproducible', async () => {
    await signIn(0);
    const input = financialInputs();
    input.positions[0]!.annualSalary = null;
    input.changes = [
      { id: 'known', positionId: 'seat', effectiveDate: '2027-01-16', annualSalary: 120000 },
    ];
    const plan = await repo.create(workspaces[1]!, 'Version source', input);
    const legacy = await client
      .rpc('clone_scenario', {
        source_id: plan.id,
        expected_revision: plan.revision,
        new_name: 'Legacy review',
        as_snapshot: true,
      })
      .single<{ id: string }>();
    if (legacy.error) throw legacy.error;
    const loaded = (await repo.list(workspaces[1])).scenarios.find(
      (scenario) => scenario.id === legacy.data.id,
    )!;
    expect(loaded.snapshotEngineVersion).toBe(LEGACY_ENGINE_VERSION);
    expect(calculateScenarioForecast(loaded).monthlyCosts[0]!.total).toBe(0);
    const historicalCopy = await repo.clone(loaded, 'Preserved copy', true);
    expect(historicalCopy.snapshotEngineVersion).toBe(LEGACY_ENGINE_VERSION);
    const editable = await repo.clone(loaded, 'Recalculated plan', false);
    expect(editable.snapshotEngineVersion).toBeNull();
    expect(calculateScenarioForecast(editable).monthlyCosts[0]!.total).toBe(6193.55);
    const review = await repo.clone(editable, 'New review', true);
    expect(review.snapshotEngineVersion).toBe(ENGINE_VERSION);
    const oldClientCopy = await client
      .rpc('clone_scenario', {
        source_id: review.id,
        expected_revision: review.revision,
        new_name: 'Existing review copy',
        as_snapshot: true,
      })
      .single<{ snapshot_engine_version: string }>();
    if (oldClientCopy.error) throw oldClientCopy.error;
    expect(oldClientCopy.data.snapshot_engine_version).toBe(ENGINE_VERSION);
    const audit = await admin
      .from('audit_log')
      .select('changes')
      .eq('scenario_id', review.id)
      .single();
    expect(audit.data?.changes.snapshotEngineVersion).toBe(ENGINE_VERSION);
    const invalid = await client.rpc('clone_scenario_versioned', {
      source_id: plan.id,
      expected_revision: plan.revision,
      new_name: 'Invalid engine',
      as_snapshot: true,
      engine_version: 'future',
    });
    expect(invalid.error?.message).toContain('Unsupported calculation engine');
    const forbidden = await admin
      .from('scenarios')
      .update({ snapshot_engine_version: LEGACY_ENGINE_VERSION })
      .eq('id', review.id);
    expect(forbidden.error?.message).toContain('immutable');
  });

  it('persists scheduled contractor terms and preserves the prior engine interpretation in copied reviews', async () => {
    await signIn(0);
    const inputs = financialInputs();
    Object.assign(inputs.positions[0]!, {
      kind: 'contractor',
      contractorMode: 'monthly',
      monthlyFee: 3100,
      fte: 0.25,
    });
    inputs.changes = [
      { id: 'fee', positionId: 'seat', effectiveDate: '2027-02-01', monthlyFee: 6200 },
    ];
    const plan = await repo.create(workspaces[1]!, 'Scheduled contractor terms', inputs);
    const review = await repo.clone(plan, 'Current compensation review', true);
    expect(review.snapshotEngineVersion).toBe(ENGINE_VERSION);
    const previous = await client
      .rpc('clone_scenario_versioned', {
        source_id: plan.id,
        expected_revision: plan.revision,
        new_name: 'Prior compensation review',
        as_snapshot: true,
        engine_version: PREVIOUS_ENGINE_VERSION,
      })
      .single<{ id: string }>();
    if (previous.error) throw previous.error;
    const rows = (await repo.list(workspaces[1])).scenarios;
    const current = rows.find((row) => row.id === review.id)!;
    const historical = rows.find((row) => row.id === previous.data.id)!;
    expect(current.inputs).toEqual(inputs);
    expect(calculateScenarioForecast(current).monthlyCosts.map((m) => m.total)).toEqual([
      3100, 6200, 6200,
    ]);
    expect(calculateScenarioForecast(historical).monthlyCosts.map((m) => m.total)).toEqual([
      3100, 3100, 3100,
    ]);
    const copy = await repo.clone(historical, 'Retained prior interpretation', true);
    expect(copy.snapshotEngineVersion).toBe(PREVIOUS_ENGINE_VERSION);
    expect(calculateScenarioForecast(copy).monthlyCosts[1]!.total).toBe(3100);
  });

  it.each([null, LEGACY_ENGINE_VERSION, PREVIOUS_ENGINE_VERSION])(
    'reads, exports and copies historical %s reviews without applying current field rules',
    async (version) => {
      await signIn(0);
      const inputs = financialInputs();
      inputs.changes = [
        {
          id: 'old-extra',
          positionId: 'seat',
          effectiveDate: '2027-02-01',
          monthlyFee: 'previously unrecognized',
        } as any,
      ];
      const id = insertHistoricalReview(workspaces[1]!, inputs, version);
      const historical = (await repo.list(workspaces[1])).scenarios.find((row) => row.id === id)!;
      expect(historical.inputs).toEqual(inputs);
      expect(historical.snapshotEngineVersion).toBe(version);
      const forecast = calculateScenarioForecast(historical);
      expect(forecast.monthlyCosts.map((month) => month.total)).toEqual([12000, 12000, 12000]);
      const book = new Excel.Workbook();
      await book.xlsx.load((await buildForecastWorkbook(historical, forecast)) as any);
      expect(book.getWorksheet('Monthly forecast')!.getCell('D2').value).toBe(12000);
      const copy = await repo.clone(historical, 'Preserved historical fields', true);
      expect(copy.inputs).toEqual(inputs);
      expect(copy.snapshotEngineVersion).toBe(version ?? LEGACY_ENGINE_VERSION);
      expect(calculateScenarioForecast(copy)).toEqual(forecast);
      const before = await repo.list(workspaces[1]);
      await expect(repo.clone(historical, 'Invalid current copy', false)).rejects.toThrow(
        'scenario_input_contract',
      );
      expect((await repo.list(workspaces[1])).scenarios).toEqual(before.scenarios);
      const corrected = structuredClone(inputs);
      delete corrected.changes[0]!.monthlyFee;
      const alternative = await repo.createAlternative(
        historical,
        'Explicitly corrected plan',
        corrected,
      );
      expect(calculateScenarioForecast(alternative).version).toBe(ENGINE_VERSION);
      expect(
        (await repo.list(workspaces[1])).scenarios.find((row) => row.id === id)!.inputs,
      ).toEqual(inputs);
    },
  );

  it('allows viewer exports, denies changes and hides the workspace immediately after revocation', async () => {
    await signIn(0);
    const created = await client.rpc('create_workspace', {
      workspace_name: 'Adapter viewer workspace',
      initial_inputs: financialInputs(),
    });
    if (created.error) throw created.error;
    const target = created.data as string;
    workspaces.push(target);
    const invite = await client.rpc('invite_member', {
      target_workspace: target,
      invited_email: users[1]!.email,
      invited_role: 'viewer',
    });
    if (invite.error) throw invite.error;
    await signIn(1);
    const accepted = await client.rpc('accept_invitation', { invitation_id: invite.data });
    if (accepted.error) throw accepted.error;
    const checkRole = () => repo.memberRole(target, users[1]!.id, new AbortController().signal);
    expect(await checkRole()).toBe('viewer');
    const visible = await repo.list(target);
    expect(visible.workspaces).toEqual([
      { id: target, name: 'Adapter viewer workspace', role: 'viewer' },
    ]);
    const baseline = visible.scenarios.find((scenario) => scenario.name === 'Baseline')!;
    expect(baseline.inputs.positions[0]!.annualSalary).toBe(120000);
    await expect(repo.save(baseline, baseline.inputs)).rejects.toThrow('Not authorized');
    await expect(repo.clone(baseline, 'Viewer copy', false)).rejects.toThrow('Not authorized');
    await expect(repo.create(target, 'Viewer plan', baseline.inputs)).rejects.toThrow(
      'Not authorized',
    );
    await expect(
      repo.createAlternative(baseline, 'Viewer alternative', baseline.inputs),
    ).rejects.toThrow('Not authorized');
    expect((await repo.list(target)).scenarios).toEqual(visible.scenarios);
    const forecast = calculateForecast(baseline.inputs);
    const bytes = await buildForecastWorkbook(baseline, forecast);
    const book = new Excel.Workbook();
    await book.xlsx.load(bytes as any);
    expect(book.getWorksheet('Monthly forecast')!.getCell('D2').value).toBe(12000);
    const session = (await client.auth.getSession()).data.session!;
    await signIn(0);
    const revoked = await client.rpc('set_member_role', {
      target_workspace: target,
      target_user: users[1]!.id,
      new_role: null,
    });
    if (revoked.error) throw revoked.error;
    const resumed = await client.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
    if (resumed.error) throw resumed.error;
    expect(await checkRole()).toBeNull();
    expect(await repo.list(target)).toEqual({ workspaces: [], scenarios: [] });
    await expect(repo.save(baseline, baseline.inputs)).rejects.toThrow('Not authorized');
  });

  it('preserves prior accruals on shared reviews and reconciles corrected cents and incomplete cumulative costs in XLSX', async () => {
    await signIn(0);
    const inputs = financialInputs();
    Object.assign(inputs.positions[0]!, { annualSalary: 120000.06, employerPercent: 0 });
    inputs.expenses = [
      {
        id: 'shared',
        name: 'Setup',
        teamId: null,
        category: 'Software',
        amount: 150,
        currency: 'CAD',
        startDate: '2027-01-01',
        endDate: null,
        cadence: 'once',
      },
    ];
    const plan = await repo.create(workspaces[0]!, 'Current accrual check', inputs);
    const old = await client.rpc('clone_scenario_versioned', {
      source_id: plan.id,
      expected_revision: plan.revision,
      new_name: 'Prior accrual review',
      as_snapshot: true,
      engine_version: '2.1.0',
    });
    expect(old.error).toBeNull();
    const before = (await repo.list(plan.workspaceId)).scenarios.find(
      (row) => row.id === old.data.id,
    )!;
    const preserved = await repo.clone(before, 'Unchanged prior accrual copy', true);
    expect(preserved.snapshotEngineVersion).toBe('2.1.0');
    expect(calculateScenarioForecast(preserved).monthlyCosts[0]!.total).toBe(10000);
    const review = await repo.clone(plan, 'Corrected accrual review', true);
    expect(review.snapshotEngineVersion).toBe(ENGINE_VERSION);
    const forecast = calculateScenarioForecast(review);
    const bytes = await buildForecastWorkbook(review, forecast);
    const book = new Excel.Workbook();
    await book.xlsx.load(bytes as any);
    const sheet = book.getWorksheet('Monthly forecast')!;
    const column = (name: string) => (sheet.getRow(1).values as string[]).indexOf(name);
    expect(sheet.getCell(2, column('Known expense USD')).value).toBe(10000.01);
    expect(sheet.getCell(3, column('Cumulative known USD')).value).toBe(20000.02);
    expect(sheet.getCell(3, column('Complete')).value).toBe('Yes');
    expect(sheet.getCell(3, column('Cumulative complete')).value).toBe('No');
  });

  it('reloads fractional contracts under both closing policies and reconciles each review to its workbook', async () => {
    await signIn(0);
    const inputs = financialInputs();
    const first = inputs.positions[0]!;
    first.fte = 0.33335;
    inputs.teams.push({ ...inputs.teams[0]!, id: 'other', name: 'Other' });
    inputs.positions.push({ ...first, id: 'other-seat', teamId: 'other', fte: 0.66665 });
    inputs.changes = [
      { id: 'move', positionId: 'other-seat', effectiveDate: '2027-02-15', teamId: 'team' },
    ];
    const plan = await repo.create(workspaces[1]!, 'Two teams', inputs);
    const old = await client.rpc('clone_scenario_versioned', {
      source_id: plan.id,
      expected_revision: plan.revision,
      new_name: 'Rounded review',
      as_snapshot: true,
      engine_version: '2.1.1',
    });
    expect(old.error).toBeNull();
    const current = await repo.clone(plan, 'Consolidated review', true);
    const saved = (await repo.list(plan.workspaceId)).scenarios;
    for (const [id, version, jan] of [
      [old.data.id, '2.1.1', 1.0001],
      [current.id, ENGINE_VERSION, 1],
    ] as const) {
      const snapshot = saved.find((row) => row.id === id)!;
      const copy = await repo.clone(snapshot, 'Copy of ' + version, true);
      expect(copy.snapshotEngineVersion).toBe(version);
      const forecast = calculateScenarioForecast(copy);
      expect(forecast.monthlyCosts.map((row) => row.fte)).toEqual([jan, 1, 1]);
      expect(forecast.monthlyCosts.map((row) => row.total)).toEqual([12000, 12000, 12000]);
      await expect(repo.save(snapshot, inputs)).rejects.toThrow('immutable');
      const book = new Excel.Workbook();
      await book.xlsx.load((await buildForecastWorkbook(copy, forecast)) as any);
      for (const [name, fte, usd] of [
        ['Monthly forecast', jan, 12000],
        ['Quarterly forecast', 1, 36000],
        ['Annual forecast', 1, 36000],
        ['Monthly by team', version === '2.1.1' ? 0.3334 : 0.33335, 4000.2],
      ] as const) {
        const sheet = book.getWorksheet(name)!;
        const value = (key: string) =>
          sheet.getCell(2, (sheet.getRow(1).values as string[]).indexOf(key)).value;
        expect(value('Month-end FTE')).toBe(fte);
        expect(value('Known expense USD')).toBe(usd);
        expect(value('Engine version')).toBe(version);
      }
    }
  });

  it('reconciles a committed salary change when the response is lost, without duplicate writes', async () => {
    await signIn(0);
    const base = await repo.create(workspaces[1]!, 'Loss of confirmation', financialInputs());
    const inputs = structuredClone(base.inputs);
    inputs.positions[0]!.annualSalary = 150000;
    const realFetch = globalThis.fetch;
    let committed = 0;
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const res = await realFetch(input, init);
      if (new URL(res.url).pathname.endsWith('/rpc/save_scenario') && res.ok) {
        await res.arrayBuffer();
        committed++;
        throw new TypeError('Synthetic connection lost after database commit');
      }
      return res;
    });
    try {
      await expect(repo.save(base, inputs)).rejects.toThrow(/not confirmed.*reload/i);
    } finally {
      transport.mockRestore();
    }
    expect(committed).toBe(1);
    const latest = (await repo.list(workspaces[1])).scenarios.find((x) => x.id === base.id)!;
    expect(latest.revision).toBe(base.revision + 1);
    expect(latest.inputs).toEqual(inputs);
    expect(calculateScenarioForecast(latest).monthlyCosts.map((m) => m.total)).toEqual([
      15000, 15000, 15000,
    ]);
    const audit = await repo.audit(workspaces[1]!);
    expect(
      audit.filter((row) => row.scenarioId === base.id && row.revision === latest.revision),
    ).toHaveLength(1);
    await expect(repo.save(base, inputs)).rejects.toThrow('REVISION_CONFLICT');
  });
});
