import { assertPlanningHistory } from '../domain/planningHistory';
import type { AuditEntry, MemberRole, Scenario, ScenarioInputs, Workspace } from '../domain/types';
import { sampleInputs, uid } from '../domain/sample';
import { assertInputs } from '../domain/validation';
import {
  ENGINE_VERSION,
  LEGACY_ENGINE_VERSION,
  inputsForEngine,
  scenarioEngineVersion,
} from '../domain/versions';
export interface Repository {
  memberRole?(workspaceId: string, userId: string, signal: AbortSignal): Promise<MemberRole | null>;
  list(workspaceId?: string): Promise<{ workspaces: Workspace[]; scenarios: Scenario[] }>;
  save(scenario: Scenario, inputs: ScenarioInputs, name?: string): Promise<Scenario>;
  clone(scenario: Scenario, name: string, snapshot: boolean): Promise<Scenario>;
  createAlternative(source: Scenario, name: string, inputs: ScenarioInputs): Promise<Scenario>;
  create(workspaceId: string, name: string, inputs: ScenarioInputs): Promise<Scenario>;
  audit(workspaceId: string): Promise<AuditEntry[]>;
}
type LocalState = { workspace: Workspace; scenarios: Scenario[]; audit: AuditEntry[] };
export const LOCAL_KEY = 'forma.planner.v1';
// Scenarios and audit entries share one storage key. Keep the full read/check/write
// sequence exclusive, including the first read that creates the sample workspace.
let localQueue: Promise<void> = Promise.resolve();
function withLocalLock<T>(operation: () => Promise<T>): Promise<T> {
  if (typeof window !== 'undefined' && window.navigator?.locks)
    return window.navigator.locks.request(LOCAL_KEY, operation);

  // Native runtimes and older web contexts can coordinate within one JS runtime.
  const result = localQueue.then(operation);
  localQueue = result.then(
    () => {},
    () => {},
  );
  return result;
}

export class LocalRepository implements Repository {
  constructor(
    private storage: {
      getItem(key: string): Promise<string | null>;
      setItem(key: string, value: string): Promise<void>;
    },
  ) {}
  private access<T>(operation: (state: LocalState) => Promise<T> | T): Promise<T> {
    return withLocalLock(async () => operation(await this.read()));
  }
  private async read(): Promise<LocalState> {
    const stored = await this.storage.getItem(LOCAL_KEY);
    if (stored) {
      const state = JSON.parse(stored) as LocalState;
      for (const s of state.scenarios) inputsForEngine(s.inputs, scenarioEngineVersion(s));
      return state;
    }
    const workspace: Workspace = { id: uid(), name: 'Acme Engineering', role: 'owner' };
    const now = new Date().toISOString();
    const scenario: Scenario = {
      id: uid(),
      workspaceId: workspace.id,
      name: 'Baseline plan',
      kind: 'plan',
      revision: 1,
      createdAt: now,
      updatedAt: now,
      inputs: sampleInputs(),
    };
    const state: LocalState = { workspace, scenarios: [scenario], audit: [] };
    await this.storage.setItem(LOCAL_KEY, JSON.stringify(state));
    return state;
  }
  async list() {
    return this.access((state) => ({ workspaces: [state.workspace], scenarios: state.scenarios }));
  }
  private async mutate(
    scenario: Scenario,
    name: string,
    operation: (current: Scenario) => Scenario,
  ): Promise<Scenario> {
    if (!name.trim() || name.trim().length > 100)
      throw new Error('Use a scenario name between 1 and 100 characters.');
    return this.access(async (state) => {
      const current = state.scenarios.find((s) => s.id === scenario.id);
      if (!current || current.revision !== scenario.revision)
        throw new Error('REVISION_CONFLICT: this plan changed. Reload before saving.');
      const result = operation(current);
      inputsForEngine(result.inputs, scenarioEngineVersion(result));
      const index = state.scenarios.findIndex((s) => s.id === result.id);
      if (index < 0) state.scenarios.push(result);
      else state.scenarios[index] = result;
      state.audit.unshift({
        id: uid(),
        scenarioId: result.id,
        actor: 'You (local demo)',
        action:
          index < 0
            ? result.kind === 'snapshot'
              ? 'Snapshot created'
              : 'Plan duplicated'
            : 'Plan updated',
        at: result.updatedAt,
        revision: result.revision,
      });
      await this.storage.setItem(LOCAL_KEY, JSON.stringify(state));
      return structuredClone(result);
    });
  }
  async save(scenario: Scenario, inputs: ScenarioInputs, name = scenario.name) {
    assertInputs(inputs);
    return this.mutate(scenario, name, (current) => {
      assertPlanningHistory(current.inputs, inputs);
      if (current.kind === 'snapshot')
        throw new Error('Snapshots are read-only. Duplicate this snapshot to edit it.');
      return {
        ...current,
        name: name.trim(),
        inputs: structuredClone(inputs),
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
      };
    });
  }
  async clone(scenario: Scenario, name: string, snapshot: boolean) {
    return this.mutate(scenario, name, (current) => ({
      ...structuredClone(current),
      id: uid(),
      name: name.trim(),
      kind: snapshot ? 'snapshot' : 'plan',
      snapshotEngineVersion: snapshot
        ? current.kind === 'snapshot'
          ? (current.snapshotEngineVersion ?? LEGACY_ENGINE_VERSION)
          : ENGINE_VERSION
        : null,
      revision: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
  }
  async createAlternative(source: Scenario, name: string, inputs: ScenarioInputs) {
    assertInputs(inputs);
    return this.mutate(source, name, (current) => {
      assertPlanningHistory(current.inputs, inputs);
      const now = new Date().toISOString();
      return {
        ...current,
        id: uid(),
        name: name.trim(),
        kind: 'plan',
        snapshotEngineVersion: null,
        revision: 1,
        inputs: structuredClone(inputs),
        createdAt: now,
        updatedAt: now,
      };
    });
  }
  async create(workspaceId: string, name: string, inputs: ScenarioInputs) {
    assertInputs(inputs);
    if (!name.trim() || name.trim().length > 100)
      throw new Error('Use a name between 1 and 100 characters.');
    return this.access(async (state) => {
      if (state.workspace.id !== workspaceId) throw new Error('Workspace not found.');
      const now = new Date().toISOString();
      const scenario: Scenario = {
        id: uid(),
        workspaceId,
        name: name.trim(),
        kind: 'plan',
        revision: 1,
        createdAt: now,
        updatedAt: now,
        inputs: structuredClone(inputs),
      };
      state.scenarios.push(scenario);
      state.audit.unshift({
        id: uid(),
        scenarioId: scenario.id,
        action: 'Plan created',
        actor: 'You (local demo)',
        at: now,
        revision: 1,
      });
      await this.storage.setItem(LOCAL_KEY, JSON.stringify(state));
      return scenario;
    });
  }
  async audit() {
    return this.access((state) => state.audit);
  }
}
