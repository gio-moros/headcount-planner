import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { assertLocalRecoveryTarget } from '../../scripts/recovery-drill';
import type { ScenarioInputs } from '../../src/domain/types';

/** Reproduce a pre-upgrade row without weakening current public write permissions. */
export function insertHistoricalReview(
  workspaceId: string,
  inputs: ScenarioInputs,
  version: string | null,
) {
  const projectId =
    readFileSync('supabase/config.toml', 'utf8').match(/^project_id\s*=\s*"([^"]+)"/m)?.[1] ?? '';
  const run = (args: string[], input?: string) =>
    execFileSync('docker', args, {
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 10000,
    }).trim();
  const container = `supabase_db_${projectId}`;
  const dockerHost =
    process.env.DOCKER_HOST ??
    run(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
  const labels = JSON.parse(run(['inspect', container, '--format', '{{json .Config.Labels}}']));
  assertLocalRecoveryTarget(dockerHost, projectId, labels, process.cwd());
  if (!/^[a-f0-9-]{36}$/.test(workspaceId)) throw new Error('Invalid fixture workspace ID');
  if (version !== null && !['2.0.0', '2.0.1'].includes(version))
    throw new Error('Expected a historical version');
  const id = randomUUID();
  const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
  const inserted = run(
    [
      'exec',
      '-i',
      container,
      'psql',
      '-X',
      '-qAt',
      '-U',
      'postgres',
      '--dbname',
      'postgres',
      '--set',
      'ON_ERROR_STOP=1',
    ],
    `insert into public.scenarios(id,workspace_id,name,kind,inputs,snapshot_engine_version)
    select ${literal(id)}::uuid,id,'Historical input fixture','snapshot',${literal(JSON.stringify(inputs))}::jsonb,${version === null ? 'null' : literal(version)}
    from public.workspaces where id=${literal(workspaceId)}::uuid and name='Adapter workspace B'
    returning id;`,
  );
  if (inserted !== id)
    throw new Error('Historical fixture requires the disposable adapter workspace');
  return id;
}
