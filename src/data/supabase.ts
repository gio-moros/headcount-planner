import { assertPlanningHistory } from '../domain/planningHistory';
import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Repository } from './repository';
import type { AuditEntry, Scenario, ScenarioInputs, Workspace } from '../domain/types';
import { assertInputs } from '../domain/validation';
import { ENGINE_VERSION, inputsForEngine, scenarioEngineVersion } from '../domain/versions';
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const supabase =
  url && key
    ? createClient(url, key, {
        auth: {
          storage: AsyncStorage,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;
type ScenarioRow = {
  id: string;
  workspace_id: string;
  name: string;
  kind: 'plan' | 'snapshot';
  snapshot_engine_version: string | null;
  revision: number;
  inputs: unknown;
  created_at: string;
  updated_at: string;
};
function scenarioFromRow(row: ScenarioRow): Scenario {
  const scenario: Scenario = {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    kind: row.kind,
    snapshotEngineVersion: row.snapshot_engine_version ?? null,
    revision: row.revision,
    inputs: row.inputs as ScenarioInputs,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  inputsForEngine(scenario.inputs, scenarioEngineVersion(scenario));
  return scenario;
}
// A broken connection cannot tell us whether PostgreSQL committed the transaction.
// Never replay a write automatically, especially a copy or a new scenario.
const SAVE_TIMEOUT_MS = 30_000;
const uncertainSave = () =>
  new Error(
    'Save not confirmed. Reload the latest plan before retrying. The change may already have been saved.',
  );
type WriteExpectation = {
  workspaceId: string;
  kind: Scenario['kind'];
  update?: Pick<Scenario, 'id' | 'revision'>;
  copiedFrom?: string;
  snapshotVersion?: string;
};
async function writeScenario(
  operation:
    'save_scenario' | 'clone_scenario_versioned' | 'create_alternative' | 'create_scenario',
  parameters: Record<string, unknown>,
  expected: WriteExpectation,
): Promise<Scenario> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(uncertainSave());
      controller.abort();
    }, SAVE_TIMEOUT_MS);
  });
  try {
    const request = supabase!
      .rpc(operation, parameters)
      .abortSignal(controller.signal)
      .single<ScenarioRow>();
    const { data, error, status } = await Promise.race([request, timeout]);
    if (status === 401 || status === 403) throw new Error('Not authorized');
    if (status === 0 || status === 408 || status >= 500) throw uncertainSave();
    if (error) throw error;
    if (
      !data?.id ||
      data.workspace_id !== expected.workspaceId ||
      data.kind !== expected.kind ||
      data.id === expected.copiedFrom ||
      (expected.kind === 'snapshot' && data.snapshot_engine_version !== expected.snapshotVersion) ||
      (expected.update && data.id !== expected.update.id) ||
      data.revision !== (expected.update ? expected.update.revision + 1 : 1)
    )
      throw uncertainSave();
    return scenarioFromRow(data);
  } finally {
    clearTimeout(timer);
  }
}

export class CloudRepository implements Repository {
  async memberRole(workspaceId: string, userId: string, signal: AbortSignal) {
    const { data, error, status } = await supabase!
      .from('workspace_members')
      .select('role')
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .abortSignal(signal)
      .maybeSingle<{ role: Workspace['role'] }>();
    if (status === 401 || status === 403) return null;
    if (error) throw error;
    return data?.role ?? null;
  }
  async list(workspaceId?: string) {
    const client = supabase!;
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError) throw authError;
    if (!auth.user) throw new Error('Sign in to open your workspace.');
    const { data: rows, error } = await client
      .from('workspace_members')
      .select('workspace_id,role,workspaces(id,name)')
      .eq('user_id', auth.user.id);
    if (error) throw error;
    if (!Array.isArray(rows))
      throw new Error('Unable to verify your workspaces. Reload to try again.');
    const workspaces = rows.map((r: any): Workspace => ({
      id: r.workspace_id,
      name: r.workspaces.name,
      role: r.role,
    }));
    const selected = workspaces.find((w) => w.id === workspaceId) ?? workspaces[0];
    if (!selected) return { workspaces, scenarios: [] };
    const result = await client
      .from('scenarios')
      .select('*')
      .eq('workspace_id', selected.id)
      .order('created_at');
    if (result.error) throw result.error;
    const scenarios = result.data as ScenarioRow[];
    if (!Array.isArray(scenarios) || scenarios.some((row) => row.workspace_id !== selected.id))
      throw new Error(
        'Unable to verify the workspace for the returned plans. Reload to try again.',
      );
    return { workspaces, scenarios: scenarios.map(scenarioFromRow) };
  }
  async save(scenario: Scenario, inputs: ScenarioInputs, name = scenario.name) {
    assertInputs(inputs);
    assertPlanningHistory(scenario.inputs, inputs);
    return writeScenario(
      'save_scenario',
      {
        scenario_id: scenario.id,
        expected_revision: scenario.revision,
        scenario_name: name,
        scenario_inputs: inputs,
      },
      { workspaceId: scenario.workspaceId, kind: 'plan', update: scenario },
    );
  }
  async clone(scenario: Scenario, name: string, snapshot: boolean) {
    return writeScenario(
      'clone_scenario_versioned',
      {
        source_id: scenario.id,
        expected_revision: scenario.revision,
        new_name: name,
        as_snapshot: snapshot,
        engine_version: ENGINE_VERSION,
      },
      {
        workspaceId: scenario.workspaceId,
        kind: snapshot ? 'snapshot' : 'plan',
        copiedFrom: scenario.id,
        snapshotVersion: snapshot ? scenarioEngineVersion(scenario) : undefined,
      },
    );
  }
  async createAlternative(source: Scenario, name: string, inputs: ScenarioInputs) {
    assertInputs(inputs);
    assertPlanningHistory(source.inputs, inputs);
    return writeScenario(
      'create_alternative',
      {
        source_id: source.id,
        expected_revision: source.revision,
        new_name: name,
        scenario_inputs: inputs,
      },
      { workspaceId: source.workspaceId, kind: 'plan', copiedFrom: source.id },
    );
  }
  async create(workspaceId: string, name: string, inputs: ScenarioInputs) {
    assertInputs(inputs);
    return writeScenario(
      'create_scenario',
      {
        target_workspace: workspaceId,
        scenario_name: name,
        scenario_inputs: inputs,
      },
      { workspaceId, kind: 'plan' },
    );
  }
  async audit(workspaceId: string): Promise<AuditEntry[]> {
    const { data, error } = await supabase!
      .from('audit_log')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('at', { ascending: false })
      .limit(100);
    if (error) throw error;
    if (!Array.isArray(data))
      throw new Error('Unable to load workspace history. Reload to try again.');
    return data.map((r) => ({
      id: r.id,
      scenarioId: r.scenario_id,
      actor: r.actor,
      action: r.action,
      revision: r.revision,
      at: r.at,
    }));
  }
}
