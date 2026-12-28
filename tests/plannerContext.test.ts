// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Scenario, Workspace } from '../src/domain/types';
import { emptyInputs } from '../src/domain/sample';
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  memberRole: vi.fn(),
  save: vi.fn(),
  clone: vi.fn(),
  create: vi.fn(),
  createAlternative: vi.fn(),
  getSession: vi.fn(),
  getItem: vi.fn(),
  authEvent: undefined as undefined | ((event: string, value: any) => void),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: mocks.getItem, setItem: vi.fn(async () => {}) },
}));
vi.mock('../src/data/supabase', () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: (callback: typeof mocks.authEvent) => {
        mocks.authEvent = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
  },
  CloudRepository: class {
    list = mocks.list;
    memberRole = mocks.memberRole;
    save = mocks.save;
    clone = mocks.clone;
    create = mocks.create;
    createAlternative = mocks.createAlternative;
  },
}));
import { PlannerProvider, usePlanner } from '../src/data/PlannerContext';
let current: ReturnType<typeof usePlanner>;
function Consumer() {
  current = usePlanner();
  return null;
}
function mount() {
  return render(React.createElement(PlannerProvider, { children: React.createElement(Consumer) }));
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function account(id: string) {
  return { user: { id } };
}
function result(id: string) {
  const workspace: Workspace = { id, name: id, role: 'owner' };
  const scenario: Scenario = {
    id: `plan-${id}`,
    workspaceId: id,
    name: id,
    kind: 'plan',
    revision: 1,
    inputs: emptyInputs('2027-01-01'),
    createdAt: '',
    updatedAt: '',
  };
  return { workspaces: [workspace], scenarios: [scenario] };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.memberRole.mockReset().mockResolvedValue('owner');
  mocks.getItem.mockResolvedValue(null);
  mocks.getSession.mockResolvedValue({ data: { session: account('owner') }, error: null });
  mocks.list.mockResolvedValue(result('A'));
});
afterEach(cleanup);
describe('workspace response isolation', () => {
  it.each(['account', 'workspace'] as const)(
    'rejects an old form callback after a %s change',
    async (change) => {
      mount();
      await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
      const source = current;
      const mutate = vi.fn();
      if (change === 'account') {
        await act(async () => mocks.authEvent!('SIGNED_IN', account('other-owner')));
        await waitFor(() => expect(current.loading).toBe(false));
      } else {
        mocks.list.mockResolvedValueOnce(result('B'));
        await act(async () => current.switchWorkspace('B'));
      }
      await act(async () => {
        await expect(source.update(mutate)).rejects.toThrow(/changed.*reopen/i);
      });
      expect(mutate).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
    },
  );
  it('rejects an old callback after the active plan has a newer saved revision', async () => {
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    const source = current;
    mocks.save.mockResolvedValueOnce({ ...source.scenario!, revision: 2 });
    await act(async () => current.rename('Updated'));
    const mutate = vi.fn();
    await act(async () => {
      await expect(source.update(mutate)).rejects.toThrow('REVISION_CONFLICT');
    });
    expect(mutate).not.toHaveBeenCalled();
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });
  it('rejects both retained and current write actions after a viewer downgrade', async () => {
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    const source = current;
    const data = result('A');
    data.workspaces[0]!.role = 'viewer';
    mocks.list.mockResolvedValueOnce(data);
    await act(async () => current.reload());
    await act(async () => {
      await expect(source.rename('Old owner action')).rejects.toThrow(/changed.*reopen/i);
      await expect(current.rename('Viewer action')).rejects.toThrow('read-only');
      await expect(current.clone('Viewer copy', false)).rejects.toThrow('Editor access');
    });
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.clone).not.toHaveBeenCalled();
  });
  it('blocks a stale write even when selection changes in the same event before rerendering', async () => {
    const data = result('A');
    data.scenarios.push({ ...data.scenarios[0]!, id: 'alternative' });
    mocks.list.mockResolvedValueOnce(data);
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    const source = current;
    await act(async () => {
      current.selectScenario('alternative');
      await expect(source.rename('Old plan')).rejects.toThrow(/changed.*reopen/i);
    });
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('keeps current form callbacks valid across a token refresh for the same account', async () => {
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    const source = current;
    await act(async () => mocks.authEvent!('TOKEN_REFRESHED', account('owner')));
    mocks.save.mockResolvedValueOnce({ ...source.scenario!, revision: 2 });
    await act(async () => source.rename('Still current'));
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(current.scenario?.revision).toBe(2);
  });
  it.each(['update', 'rename', 'clone', 'create', 'createAlternative'] as const)(
    'rejects a retained %s callback after selecting a different scenario before any write',
    async (operation) => {
      const data = result('A');
      data.scenarios.push({ ...data.scenarios[0]!, id: 'alternative', name: 'Alternative' });
      mocks.list.mockResolvedValue(data);
      mocks.save.mockResolvedValue({ ...data.scenarios[0]!, revision: 2 });
      mocks.clone.mockResolvedValue({ ...data.scenarios[0]!, id: 'copy' });
      mocks.create.mockResolvedValue({ ...data.scenarios[0]!, id: 'new' });
      mocks.createAlternative.mockResolvedValue({ ...data.scenarios[0]!, id: 'preview' });
      mount();
      await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
      const source = current;
      const mutate = vi.fn();
      const actions = {
        update: () => source.update(mutate),
        rename: () => source.rename('Old rename'),
        clone: () => source.clone('Old copy', false),
        create: () => source.create('Old blank plan', source.scenario!.inputs.assumptions),
        createAlternative: () =>
          source.createAlternative(
            'Old alternative',
            source.scenario!.inputs,
            source.scenario!.id,
            source.scenario!.revision,
          ),
      };
      act(() => current.selectScenario('alternative'));
      await act(async () => {
        await expect(actions[operation]()).rejects.toThrow(/changed.*reopen/i);
      });
      expect(mutate).not.toHaveBeenCalled();
      for (const write of [mocks.save, mocks.clone, mocks.create, mocks.createAlternative])
        expect(write).not.toHaveBeenCalled();
      expect(current.scenario?.id).toBe('alternative');
    },
  );
  it.each(['null', '[]', '42', '"old preference"', '{"workspaceId":4,"scenarioId":{}}'])(
    'loads saved plans when the selection preference is malformed: %s',
    async (preference) => {
      mocks.getItem.mockResolvedValue(preference);
      mount();
      await waitFor(() => expect(current.loading).toBe(false));
      expect(current.error).toBeNull();
      expect(current.scenario?.id).toBe('plan-A');
      expect(mocks.list).toHaveBeenCalledWith(undefined);
    },
  );
  it('restores a valid saved workspace and scenario selection', async () => {
    mocks.getItem.mockResolvedValue(JSON.stringify({ workspaceId: 'B', scenarioId: 'other-B' }));
    const data = result('B');
    data.scenarios.push({ ...data.scenarios[0]!, id: 'other-B', name: 'Alternative' });
    mocks.list.mockResolvedValue(data);
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('other-B'));
    expect(mocks.list).toHaveBeenCalledWith('B');
  });
  it('recovers from a rejected session lookup without exposing its payload', async () => {
    mocks.getSession.mockRejectedValueOnce(new Error('secret session payload'));
    mount();
    await waitFor(() => expect(current.loading).toBe(false));
    expect(current.session).toBeNull();
    expect(current.error).toMatch(/restore your sign-in/);
    expect(current.error).not.toContain('secret session payload');
    expect(mocks.list).not.toHaveBeenCalled();
    await act(async () => current.retryAuth());
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    expect(current.error).toBeNull();
  });
  it('retains a visible recovery message when session lookup returns an error', async () => {
    mocks.getSession.mockResolvedValueOnce({
      data: { session: null },
      error: new Error('private detail'),
    });
    mount();
    await waitFor(() => expect(current.loading).toBe(false));
    expect(current.error).toMatch(/restore your sign-in/);
    expect(current.error).not.toContain('private detail');
    expect(current.canEdit).toBe(false);
  });
  it('ignores a rejected initial lookup after a successful sign-in event', async () => {
    const initial = deferred<any>();
    mocks.getSession.mockReturnValueOnce(initial.promise);
    mount();
    await act(async () => mocks.authEvent!('SIGNED_IN', account('new-user')));
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    await act(async () => initial.reject(new Error('stale error')));
    expect(current.session?.user.id).toBe('new-user');
    expect(current.error).toBeNull();
  });
  it('ignores a session rejection and queued auth event after unmount', async () => {
    const initial = deferred<any>();
    mocks.getSession.mockReturnValueOnce(initial.promise);
    const view = mount();
    view.unmount();
    await act(async () => {
      initial.reject(new Error('late failure'));
      mocks.authEvent!('SIGNED_IN', account('late-user'));
    });
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it('discards a pending load after sign-out', async () => {
    const load = deferred<ReturnType<typeof result>>();
    mocks.list.mockReturnValue(load.promise);
    mount();
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    await act(async () => {
      mocks.authEvent!('SIGNED_OUT', null);
    });
    await act(async () => {
      load.resolve(result('A'));
    });
    expect(current.session).toBeNull();
    expect(current.scenarios).toEqual([]);
    expect(current.workspaces).toEqual([]);
    expect(current.canEdit).toBe(false);
    expect(current.loading).toBe(false);
  });
  it('keeps the latest workspace when requests finish out of order', async () => {
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    const slow = deferred<ReturnType<typeof result>>();
    mocks.list.mockImplementation(async (id) => (id === 'B' ? slow.promise : result('C')));
    let first!: Promise<void>;
    act(() => {
      first = current.switchWorkspace('B');
    });
    await waitFor(() => expect(mocks.list).toHaveBeenCalledWith('B'));
    await act(async () => {
      await current.switchWorkspace('C');
    });
    await act(async () => {
      slow.resolve(result('B'));
      await first;
    });
    expect(current.workspace?.id).toBe('C');
    expect(current.scenario?.id).toBe('plan-C');
  });
  it('does not insert a late saved plan into the next workspace', async () => {
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    const save = deferred<Scenario>();
    mocks.save.mockReturnValue(save.promise);
    let saving!: Promise<void>;
    act(() => {
      saving = current.rename('Changed');
    });
    mocks.list.mockResolvedValue(result('B'));
    await act(async () => {
      await current.switchWorkspace('B');
    });
    await act(async () => {
      save.resolve({ ...result('A').scenarios[0]!, name: 'Changed', revision: 2 });
      await saving;
    });
    expect(current.scenarios.map((s) => s.workspaceId)).toEqual(['B']);
    expect(current.scenario?.id).toBe('plan-B');
    expect(current.notice).toBeNull();
    expect(current.saving).toBe(false);
  });
  it('does not switch back when a save finishes after selecting another scenario', async () => {
    const data = result('A');
    data.scenarios.push({ ...data.scenarios[0]!, id: 'alternative', name: 'Alternative' });
    mocks.list.mockResolvedValue(data);
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    const save = deferred<Scenario>();
    mocks.save.mockReturnValueOnce(save.promise);
    let saving!: Promise<void>;
    act(() => {
      saving = current.rename('Renamed baseline');
    });
    act(() => current.selectScenario('alternative'));
    await act(async () => {
      save.resolve({ ...data.scenarios[0]!, name: 'Renamed baseline', revision: 2 });
      await saving;
    });
    expect(current.scenario?.id).toBe('alternative');
    expect(current.scenarios.find((s) => s.id === 'plan-A')?.revision).toBe(2);
  });
  it('reloads after a pending save settles so a late response cannot replace newer data', async () => {
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    const save = deferred<Scenario>();
    mocks.save.mockReturnValueOnce(save.promise);
    let saving!: Promise<void>;
    let reloading!: Promise<void>;
    act(() => {
      saving = current.rename('Saved');
    });
    const latest = result('A');
    latest.scenarios[0]!.revision = 3;
    latest.scenarios[0]!.name = 'Latest server revision';
    mocks.list.mockResolvedValueOnce(latest);
    await act(async () => {
      reloading = current.reload();
    });
    expect(mocks.list).toHaveBeenCalledTimes(1);
    await act(async () => {
      save.resolve({ ...result('A').scenarios[0]!, name: 'Saved', revision: 2 });
      await saving;
      await reloading;
    });
    expect(current.scenario?.revision).toBe(3);
    expect(current.scenario?.name).toBe('Latest server revision');
  });
  it('can reload after an in-flight save fails', async () => {
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    const save = deferred<Scenario>();
    mocks.save.mockReturnValueOnce(save.promise);
    let saving!: Promise<unknown>;
    let reloading!: Promise<void>;
    act(() => {
      saving = current.rename('Failed save').catch((error) => error);
    });
    act(() => {
      reloading = current.reload();
    });
    await act(async () => {
      save.reject(new Error('REVISION_CONFLICT'));
      await saving;
      await reloading;
    });
    expect(current.scenario?.name).toBe('A');
    expect(current.error).toBeNull();
    expect(current.saving).toBe(false);
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });
  it('discards a queued reload when the user changes workspace while saving', async () => {
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    const save = deferred<Scenario>();
    mocks.save.mockReturnValueOnce(save.promise);
    let saving!: Promise<void>;
    let reloading!: Promise<void>;
    act(() => {
      saving = current.rename('Saved to A');
    });
    act(() => {
      reloading = current.reload();
    });
    mocks.list.mockResolvedValueOnce(result('B'));
    await act(async () => {
      await current.switchWorkspace('B');
    });
    await act(async () => {
      save.resolve({ ...result('A').scenarios[0]!, revision: 2 });
      await saving;
      await reloading;
    });
    expect(current.workspace?.id).toBe('B');
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });
  it('does not restore an old session after a newer auth event', async () => {
    const initial = deferred<any>();
    mocks.getSession.mockReturnValue(initial.promise);
    mount();
    await act(async () => {
      mocks.authEvent!('SIGNED_IN', account('new-user'));
    });
    await act(async () => {
      initial.resolve({ data: { session: account('old-user') } });
    });
    expect(current.session?.user.id).toBe('new-user');
  });
  it('ignores an old account’s load error and supports retrying the current load', async () => {
    const old = deferred<ReturnType<typeof result>>();
    mocks.list.mockReturnValueOnce(old.promise);
    mount();
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1));
    mocks.list.mockRejectedValueOnce(new Error('Connection unavailable'));
    await act(async () => {
      mocks.authEvent!('SIGNED_IN', account('next-user'));
    });
    await waitFor(() => expect(current.error).toBe('Connection unavailable'));
    await act(async () => {
      old.reject(new Error('Previous account error'));
    });
    expect(current.error).toBe('Connection unavailable');
    await act(async () => {
      await current.reload();
    });
    expect(current.error).toBeNull();
    expect(current.scenario?.id).toBe('plan-A');
  });
});

describe('open workspace permissions and save feedback', () => {
  const focus = () =>
    act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
  it('clears the loaded scenario, forecast and obsolete actions when a viewer loses access', async () => {
    const initial = result('A');
    initial.workspaces[0]!.role = 'viewer';
    mocks.list.mockResolvedValueOnce(initial);
    mount();
    await waitFor(() => expect(current.forecast).toBeDefined());
    const pending = deferred<ReturnType<typeof result>>();
    mocks.list.mockReturnValueOnce(pending.promise);
    mocks.memberRole.mockResolvedValueOnce(null);
    await focus();
    expect(mocks.memberRole).toHaveBeenCalledWith('A', 'owner', expect.any(AbortSignal));
    expect(current.loading).toBe(true);
    expect(current.scenarios).toEqual([]);
    expect(current.workspaces).toEqual([]);
    expect(current.forecast).toBeUndefined();
    await act(async () => pending.resolve({ workspaces: [], scenarios: [] }));
    expect(current.loading).toBe(false);
    expect(current.scenario).toBeUndefined();
    expect(current.canEdit).toBe(false);
  });

  it('invalidates retained edit actions on a role downgrade and refreshes an upgraded role', async () => {
    mount();
    await waitFor(() => expect(current.canEdit).toBe(true));
    const old = current;
    const restricted = result('A');
    restricted.workspaces[0]!.role = 'viewer';
    mocks.list.mockResolvedValueOnce(restricted);
    mocks.memberRole.mockResolvedValueOnce('viewer');
    await focus();
    expect(current.canEdit).toBe(false);
    await expect(old.rename('No longer valid')).rejects.toThrow(/context changed/i);
    await expect(current.rename('Forbidden')).rejects.toThrow(/read-only/);
    expect(mocks.save).not.toHaveBeenCalled();
    await focus();
    expect(current.canEdit).toBe(true);
    expect(current.workspace?.role).toBe('owner');
  });

  it('ignores an aborted membership check when switching workspace', async () => {
    mount();
    await waitFor(() => expect(current.workspace?.id).toBe('A'));
    const stale = deferred<null>();
    mocks.memberRole.mockReturnValueOnce(stale.promise);
    await focus();
    const signal = mocks.memberRole.mock.calls[0]![2] as AbortSignal;
    mocks.list.mockResolvedValueOnce(result('B'));
    await act(async () => current.switchWorkspace('B'));
    expect(signal.aborted).toBe(true);
    await act(async () => stale.resolve(null));
    expect(current.workspace?.id).toBe('B');
    expect(current.scenario?.id).toBe('plan-B');
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });

  it('keeps a draft through one failed check, clears access on consecutive failures and offers a fresh reload', async () => {
    mount();
    await waitFor(() => expect(current.canEdit).toBe(true));
    const fail = () => mocks.memberRole.mockRejectedValueOnce(new Error('internal payload'));
    fail();
    await focus();
    expect(current.canEdit).toBe(true);
    await focus();
    fail();
    await focus();
    expect(current.canEdit).toBe(true);
    fail();
    await focus();
    expect(current.workspace).toBeUndefined();
    expect(current.forecast).toBeUndefined();
    expect(current.error).toMatch(/verify your workspace access/);
    expect(current.error).not.toContain('internal payload');
    await act(async () => current.reload());
    expect(current.error).toBeNull();
    expect(current.canEdit).toBe(true);
  });

  it('reconciles permission denial on save immediately without waiting for the timer', async () => {
    mount();
    await waitFor(() => expect(current.canEdit).toBe(true));
    mocks.list.mockResolvedValueOnce({ workspaces: [], scenarios: [] });
    mocks.save.mockRejectedValueOnce(new Error('Not authorized'));
    await act(async () => {
      await expect(current.rename('Denied')).rejects.toThrow('Not authorized');
    });
    expect(current.workspace).toBeUndefined();
    expect(current.scenarios).toEqual([]);
    expect(current.forecast).toBeUndefined();
    expect(current.saving).toBe(false);
    expect(current.notice).toBeNull();
  });

  it('never reports an earlier success while the next save is unconfirmed', async () => {
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    mocks.save.mockResolvedValueOnce({ ...current.scenario!, revision: 2, name: 'First' });
    await act(async () => current.rename('First'));
    expect(current.notice).toBe('Scenario renamed.');
    const pending = deferred<Scenario>();
    mocks.save.mockReturnValueOnce(pending.promise);
    let failure!: Promise<unknown>;
    await act(async () => {
      failure = current.rename('Second').catch((e) => e);
    });
    expect(current.saving).toBe(true);
    expect(current.notice).toBeNull();
    await act(async () => {
      pending.reject(new Error('Connection lost'));
      await failure;
    });
    expect(current.saveUnconfirmed).toBe(true);
    expect(current.scenario?.name).toBe('First');
    expect(current.error).toBe('Connection lost');
    await act(async () => current.clearError());
    expect(current.saveUnconfirmed).toBe(true);
    mocks.save.mockResolvedValueOnce({ ...current.scenario!, revision: 3, name: 'Retry' });
    await act(async () => current.rename('Retry'));
    expect(current.saveUnconfirmed).toBe(false);
    expect(current.notice).toBe('Scenario renamed.');
  });
});

describe('confirmation of a specific plan revision', () => {
  async function twoPlans() {
    const data = result('A');
    data.scenarios.push({ ...data.scenarios[0]!, id: 'other', name: 'Staffed alternative' });
    mocks.list.mockResolvedValue(data);
    mount();
    await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
    return data;
  }
  it('keeps an unresolved baseline conflict after the alternative is saved or a copy is made', async () => {
    const data = await twoPlans();
    mocks.save.mockRejectedValueOnce(new Error('REVISION_CONFLICT'));
    await act(async () => {
      await expect(current.rename('Lost')).rejects.toThrow('CONFLICT');
    });
    expect(current.saveUnconfirmed).toBe(true);
    act(() => current.selectScenario('other'));
    expect(current.saveUnconfirmed).toBe(false);
    expect(current.error).toBeNull();
    expect(current.unconfirmedScenarioIds.has('plan-A')).toBe(true);
    mocks.save.mockResolvedValueOnce({ ...data.scenarios[1]!, revision: 2 });
    await act(async () =>
      current.update((d) => {
        d.assumptions.rampDays = 12;
      }),
    );
    act(() => current.selectScenario('plan-A'));
    expect(current.notice).toBeNull();
    expect(current.saveUnconfirmed).toBe(true);
    expect(current.error).toBe('REVISION_CONFLICT');
    mocks.create.mockResolvedValueOnce({ ...data.scenarios[0]!, id: 'fresh' });
    await act(async () => current.create('New', emptyInputs().assumptions));
    expect(current.scenario?.id).toBe('fresh');
    expect(current.saveUnconfirmed).toBe(false);
    act(() => current.selectScenario('plan-A'));
    expect(current.saveUnconfirmed).toBe(true);
    await act(async () => current.reload());
    expect(current.unconfirmedScenarioIds.size).toBe(0);
  });
  it('keeps late results with the initiating scenario and never announces another plan as saved', async () => {
    const data = await twoPlans();
    for (const failed of [false, true]) {
      const response = deferred<Scenario>();
      mocks.save.mockReturnValueOnce(response.promise);
      let operation!: Promise<unknown>;
      act(() => {
        operation = current.rename('Updated').catch((e) => e);
      });
      act(() => current.selectScenario('other'));
      expect(current.savingScenarioId).toBe('plan-A');
      await act(async () => {
        if (failed) response.reject(new Error('Lost acknowledgement'));
        else response.resolve({ ...data.scenarios[0]!, revision: 2, name: 'Updated' });
        await operation;
      });
      expect(current.saving).toBe(false);
      expect(current.scenario?.id).toBe('other');
      expect(current.notice).toBeNull();
      expect(current.error).toBeNull();
      expect(current.saveUnconfirmed).toBe(false);
      act(() => current.selectScenario('plan-A'));
      expect(current.scenario?.revision).toBe(2);
      expect(current.saveUnconfirmed).toBe(failed);
      expect(current.error).toBe(failed ? 'Lost acknowledgement' : null);
    }
  });
  it('recovers one plan without clearing a second failed save and resets on workspace change', async () => {
    const data = await twoPlans();
    for (const item of data.scenarios) {
      act(() => current.selectScenario(item.id));
      mocks.save.mockRejectedValueOnce(new Error('Offline ' + item.name));
      await act(async () => {
        await expect(current.rename('New')).rejects.toThrow('Offline');
      });
      act(() => current.clearError());
      expect(current.error).toBeNull();
      expect(current.saveUnconfirmed).toBe(true);
    }
    expect(current.unconfirmedScenarioIds.size).toBe(2);
    mocks.save.mockResolvedValueOnce({ ...data.scenarios[1]!, revision: 2 });
    await act(async () => current.rename('Confirmed'));
    expect([...current.unconfirmedScenarioIds]).toEqual(['plan-A']);
    mocks.list.mockResolvedValueOnce(result('B'));
    await act(async () => current.switchWorkspace('B'));
    expect(current.unconfirmedScenarioIds.size).toBe(0);
    expect(current.error).toBeNull();
  });
});

it('distinguishes retrying a failed copy from resolving an edit to its source', async () => {
  mount();
  await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
  const base = current.scenario!;
  mocks.clone.mockRejectedValueOnce(new Error('Copy not confirmed'));
  await act(async () => {
    await expect(current.clone('Review', true)).rejects.toThrow('Copy not confirmed');
  });
  mocks.save.mockResolvedValueOnce({ ...base, revision: 2 });
  await act(async () => current.rename('Changed'));
  expect(current.error).toBe('Copy not confirmed');
  expect(current.saveUnconfirmed).toBe(true);
  mocks.clone.mockResolvedValueOnce({ ...base, id: 'copy', kind: 'snapshot' });
  await act(async () => current.clone('Review', true));
  expect(current.unconfirmedScenarioIds.size).toBe(0);
});

it('ignores a late failed shared save after the user switches to the local demo and back', async () => {
  const local = result('sample');
  mocks.getItem.mockImplementation(async (key: string) =>
    key === 'forma.planner.v1'
      ? JSON.stringify({ workspace: local.workspaces[0], scenarios: local.scenarios, audit: [] })
      : null,
  );
  mount();
  await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
  const save = deferred<Scenario>();
  mocks.save.mockReturnValueOnce(save.promise);
  let operation!: Promise<unknown>;
  act(() => {
    operation = current.rename('New').catch((error) => error);
  });
  act(() => current.setDemo(true));
  await waitFor(() => expect(current.scenario?.id).toBe('plan-sample'));
  await act(async () => {
    save.reject(new Error('Previous workspace details'));
    await operation;
  });
  expect(current.mode).toBe('local');
  expect(current.saving).toBe(false);
  expect(current.saveUnconfirmed).toBe(false);
  expect(current.error).toBeNull();
  act(() => current.setDemo(false));
  await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
  expect(current.mode).toBe('cloud');
  expect(current.notice).toBeNull();
});
it('only saves what-if results against the exact source ID and revision used for the preview', async () => {
  mount();
  await waitFor(() => expect(current.scenario?.id).toBe('plan-A'));
  const preview = emptyInputs('2027-01-01');
  preview.assumptions.horizonMonths = 6;
  await expect(current.createAlternative('Wrong plan', preview, 'different', 1)).rejects.toThrow(
    'Recalculate the preview',
  );
  await expect(current.createAlternative('Old version', preview, 'plan-A', 0)).rejects.toThrow(
    'Recalculate the preview',
  );
  expect(mocks.createAlternative).not.toHaveBeenCalled();
  const source = current.scenario!;
  mocks.createAlternative.mockResolvedValueOnce({
    ...source,
    id: 'proposed',
    inputs: preview,
    name: 'Proposed',
  });
  await act(async () => current.createAlternative('Proposed', preview, source.id, source.revision));
  expect(mocks.createAlternative).toHaveBeenCalledWith(source, 'Proposed', preview);
  expect(current.forecast?.monthlyCosts).toHaveLength(6);
  expect(current.scenarios[0]!.inputs.assumptions.horizonMonths).toBe(24);
});
it('rejects overlapping submissions and keeps the first result authoritative', async () => {
  mount();
  await waitFor(() => expect(current.canEdit).toBe(true));
  const save = deferred<Scenario>();
  mocks.save.mockReturnValueOnce(save.promise);
  let request!: Promise<void>;
  act(() => {
    request = current.rename('First');
  });
  await expect(current.rename('Second')).rejects.toThrow('already in progress');
  expect(mocks.save).toHaveBeenCalledTimes(1);
  await act(async () => {
    save.resolve({ ...current.scenario!, name: 'First', revision: 2 });
    await request;
  });
  expect(current.scenario?.name).toBe('First');
  expect(current.saveUnconfirmed).toBe(false);
  mocks.save.mockRejectedValueOnce({});
  await act(async () => {
    await expect(current.rename('Third')).rejects.toEqual({});
  });
  expect(current.error).toContain('Reload the plan');
});
it('refuses all plan actions before a workspace is available', async () => {
  mocks.list.mockResolvedValue({ workspaces: [], scenarios: [] });
  mount();
  await waitFor(() => expect(current.loading).toBe(false));
  const input = emptyInputs('2027-01-01');
  await expect(current.update(() => {})).rejects.toThrow('read-only');
  await expect(current.rename('New')).rejects.toThrow('read-only');
  await expect(current.clone('Copy', false)).rejects.toThrow('Editor access');
  await expect(current.createAlternative('New', input, 'missing', 1)).rejects.toThrow(
    'Editor access',
  );
  await expect(current.create('New', input.assumptions)).rejects.toThrow('Editor access');
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});
