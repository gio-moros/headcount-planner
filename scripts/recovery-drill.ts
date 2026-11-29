import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { ENGINE_VERSION, PREVIOUS_ENGINE_VERSION } from '../src/domain/forecast';

const schemas = ['public', 'private', 'auth', 'supabase_migrations'];
type Table = { schema: string; name: string };
type TableProof = Table & { rows: number; digest: string };
type Inventory = { tables: TableProof[]; catalog: unknown };
const identifier = (value: string) => `"${value.replaceAll('"', '""')}"`;
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;

export function assertLocalRecoveryTarget(
  dockerHost: string,
  projectId: string,
  labels: Record<string, string>,
  directory: string,
) {
  if (!dockerHost.startsWith('unix://'))
    throw new Error('Recovery drills require a local Docker Unix socket.');
  if (!/^[a-z0-9_-]+$/.test(projectId)) throw new Error('Invalid local Supabase project ID.');
  if (
    labels['com.supabase.cli.project'] !== projectId ||
    resolve(labels['com.supabase.cli.workdir'] ?? '/') !== resolve(directory)
  )
    throw new Error('The database container must belong to this local Supabase workspace.');
}

export function assertScratchDatabase(database: string) {
  if (!/^planner_restore_[a-f0-9]{32}$/.test(database))
    throw new Error('Restore and cleanup are restricted to generated scratch database names.');
}

function docker(args: string[], input?: string) {
  return execFileSync('docker', args, {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 120000,
    maxBuffer: 16 * 1024 * 1024,
  }).trim();
}

function sql(container: string, database: string, query: string) {
  return docker(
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
      database,
      '--set',
      'ON_ERROR_STOP=1',
    ],
    query,
  );
}

function snapshotReader(container: string) {
  const child = spawn(
    'docker',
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
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  // SQL errors can include stored payloads. Keep subprocess diagnostics out of logs.
  child.stderr.resume();
  child.stdin.on('error', () => {});
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exited = new Promise<number | null>((done) => {
    child.once('exit', done);
    child.once('error', () => done(-1));
  });
  return {
    async query(query: string) {
      child.stdin.write(query + '\n');
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race([
          lines.next(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Snapshot query timed out.')), 30000);
          }),
        ]);
        if (result.done) throw new Error('Snapshot query failed. Check the local database.');
        return result.value;
      } finally {
        clearTimeout(timer);
      }
    },
    async close() {
      child.stdin.end('ROLLBACK;\n');
      const timer = setTimeout(() => child.kill('SIGTERM'), 5000);
      await exited;
      clearTimeout(timer);
    },
  };
}

const tableListSQL = `select coalesce(jsonb_agg(jsonb_build_object('schema', schemaname, 'name', tablename)
  order by schemaname, tablename), '[]') from pg_tables
  where schemaname in (${schemas.map(literal).join(',')});`;

function inventorySQL(tables: Table[]) {
  const rows = tables
    .map(
      (table) => `select jsonb_build_object(
    'schema', ${literal(table.schema)}, 'name', ${literal(table.name)},
    'rows', count(*), 'digest', md5(coalesce(string_agg(hash, '' order by hash), ''))
  ) as proof from (select md5(to_jsonb(t)::text) as hash from
    ${identifier(table.schema)}.${identifier(table.name)} t) hashes`,
    )
    .join(' union all ');
  // Names and definitions are used instead of OIDs, which change during restore.
  return `set search_path = pg_catalog;
  select jsonb_build_object('tables', (select coalesce(jsonb_agg(proof order by proof->>'schema', proof->>'name'), '[]') from (${rows}) data),
    'catalog', jsonb_build_object(
      'tables', (select jsonb_agg(jsonb_build_array(n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relowner::regrole::text,c.relacl::text) order by n.nspname,c.relname)
        from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind='r'),
      'policies', (select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p where schemaname in ('public','private')),
      'functions', (select jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_functiondef(p.oid),p.proowner::regrole::text,p.proacl::text) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid))
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f'),
      'constraints', (select jsonb_agg(jsonb_build_array(n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid)) order by n.nspname,c.relname,k.conname)
        from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private')),
      'triggers', (select jsonb_agg(jsonb_build_array(n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid),t.tgenabled) order by n.nspname,c.relname,t.tgname)
        from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and not t.tgisinternal)
  ));`;
}

function verifyPermissionsSQL() {
  const fixture = emptyInputs('2027-01-01');
  fixture.teams = [
    {
      id: 'restore-team',
      name: 'Restore team',
      description: '',
      color: '#123456',
      availability: 0.5,
      archived: false,
    },
  ];
  fixture.positions = [
    {
      ...newPosition('restore-team', '2027-01-01'),
      id: 'restore-seat',
      kind: 'contractor',
      contractorMode: 'monthly',
      monthlyFee: 100,
    },
  ];
  fixture.changes = [
    {
      id: 'restore-change',
      positionId: 'restore-seat',
      effectiveDate: '2027-02-01',
      monthlyFee: 200,
    },
  ];
  const inputs = literal(JSON.stringify(fixture));
  return `begin;
  do $drill$
  declare owner_id uuid := gen_random_uuid(); viewer_id uuid := gen_random_uuid(); outsider_id uuid := gen_random_uuid();
    target uuid; source public.scenarios; frozen public.scenarios; changed public.scenarios; rejected boolean;
  begin
    insert into auth.users(id,email) values (owner_id,owner_id||'@recovery.example.test'),
      (viewer_id,viewer_id||'@recovery.example.test'), (outsider_id,outsider_id||'@recovery.example.test');
    perform set_config('request.jwt.claim.sub', owner_id::text, true);
    perform set_config('role', 'authenticated', true);
    target := public.create_workspace('Restore verification', ${inputs}::jsonb);
    select * into strict source from public.scenarios where workspace_id=target;
    select * into strict changed from public.save_scenario(source.id, source.revision, 'Verified write', source.inputs);
    if changed.revision <> source.revision+1 then raise exception 'Restored revision check failed'; end if;
    rejected := false;
    begin perform public.save_scenario(source.id, source.revision, source.name, source.inputs);
      exception when others then
        if position('REVISION_CONFLICT' in sqlerrm) > 0 then rejected := true; else raise; end if;
    end;
    if not rejected then raise exception 'Restored stale write was accepted'; end if;
    select * into strict frozen from public.clone_scenario_versioned(changed.id, changed.revision, 'Review snapshot', true, ${literal(ENGINE_VERSION)});
    if frozen.snapshot_engine_version is distinct from ${literal(ENGINE_VERSION)} then raise exception 'Restored snapshot version was not pinned'; end if;
    rejected := false;
    begin perform public.save_scenario(frozen.id, frozen.revision, frozen.name, frozen.inputs);
      exception when others then
        if position('immutable' in lower(sqlerrm)) > 0 then rejected := true; else raise; end if;
    end;
    if not rejected then raise exception 'Restored snapshot was editable'; end if;
    perform set_config('role', 'postgres', true);
    insert into public.scenarios(workspace_id,name,kind,inputs,snapshot_engine_version)
      values(target,'Historical extra-field fixture','snapshot',
        jsonb_set(${inputs}::jsonb,'{changes,0,monthlyFee}','"previously unrecognized"'::jsonb),
        ${literal(PREVIOUS_ENGINE_VERSION)}) returning * into source;
    perform set_config('role', 'authenticated', true);
    select * into strict frozen from public.clone_scenario_versioned(source.id,source.revision,'Historical copy',true,${literal(ENGINE_VERSION)});
    if frozen.snapshot_engine_version is distinct from ${literal(PREVIOUS_ENGINE_VERSION)} or frozen.inputs <> source.inputs then
      raise exception 'Restored historical snapshot contract was not preserved'; end if;
    rejected := false;
    begin perform public.clone_scenario_versioned(source.id,source.revision,'Invalid editable copy',false,${literal(ENGINE_VERSION)});
      exception when check_violation then
        if position('scenario_input_contract' in sqlerrm) > 0 then rejected := true; else raise; end if;
    end;
    if not rejected then raise exception 'Restored editable copy bypassed the current contract'; end if;
    perform set_config('role', 'postgres', true);
    insert into public.workspace_members(workspace_id,user_id,email,role)
      values(target,viewer_id,viewer_id||'@recovery.example.test','viewer');
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claim.sub', viewer_id::text, true);
    if (select count(*) from public.scenarios where workspace_id=target) <> 4 then raise exception 'Restored viewer read failed'; end if;
    rejected := false;
    begin perform public.save_scenario(changed.id, changed.revision, changed.name, changed.inputs);
      exception when others then
        if position('Not authorized' in sqlerrm) > 0 then rejected := true; else raise; end if;
    end;
    if not rejected then raise exception 'Restored viewer could write'; end if;
    perform set_config('request.jwt.claim.sub', outsider_id::text, true);
    if exists(select 1 from public.scenarios where workspace_id=target) then raise exception 'Restored workspace isolation failed'; end if;
    perform set_config('role', 'anon', true);
    rejected := false;
    begin perform 1 from public.scenarios;
      exception when insufficient_privilege then rejected := true;
    end;
    if not rejected then raise exception 'Restored anonymous access was allowed'; end if;
  end $drill$;
  rollback;`;
}

export async function recoveryDrill() {
  const started = Date.now();
  const directory = process.cwd();
  const config = readFileSync(join(directory, 'supabase/config.toml'), 'utf8');
  const projectId = config.match(/^project_id\s*=\s*"([^"]+)"/m)?.[1] ?? '';
  if (!/^[a-z0-9_-]+$/.test(projectId)) throw new Error('Invalid local Supabase project ID.');
  const container = `supabase_db_${projectId}`;
  const dockerHost =
    process.env.DOCKER_HOST ??
    docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
  const labels = JSON.parse(docker(['inspect', container, '--format', '{{json .Config.Labels}}']));
  assertLocalRecoveryTarget(dockerHost, projectId, labels, directory);
  const database = `planner_restore_${randomUUID().replaceAll('-', '')}`;
  assertScratchDatabase(database);
  const temporary = mkdtempSync(join(tmpdir(), 'planner-recovery-'));
  const archive = join(temporary, 'planner.dump');
  let created = false;
  let reader: ReturnType<typeof snapshotReader> | undefined;
  let stage = 'snapshot';
  let report: Record<string, unknown> | undefined;
  try {
    reader = snapshotReader(container);
    const snapshot = await reader.query(
      "set idle_in_transaction_session_timeout = '180s'; begin isolation level repeatable read read only; select pg_export_snapshot();",
    );
    if (!/^[0-9A-F-]+$/i.test(snapshot)) throw new Error('Invalid exported snapshot identifier.');
    const tables: Table[] = JSON.parse(await reader.query(tableListSQL));
    const expected: Inventory = JSON.parse(await reader.query(inventorySQL(tables)));
    stage = 'backup';
    const output = openSync(archive, 'wx', 0o600);
    try {
      execFileSync(
        'docker',
        [
          'exec',
          container,
          'pg_dump',
          '-U',
          'postgres',
          '--dbname',
          'postgres',
          '--format=custom',
          `--snapshot=${snapshot}`,
          '--lock-wait-timeout=10000',
          ...schemas.flatMap((schema) => ['--schema', schema]),
        ],
        { stdio: ['ignore', output, 'pipe'], timeout: 120000 },
      );
    } finally {
      closeSync(output);
    }
    await reader.close();
    reader = undefined;
    const backupMs = Date.now() - started;
    stage = 'scratch database creation';
    sql(container, 'postgres', `create database ${identifier(database)} template template0;`);
    created = true;
    // Schema-specific dumps exclude dependencies. Use the local stack's installed roles and extensions.
    sql(
      container,
      database,
      `drop schema public; create schema extensions;
      create extension pg_jsonschema with schema extensions;
      create extension pgcrypto with schema extensions;
      create extension "uuid-ossp" with schema extensions;`,
    );
    stage = 'restore';
    const input = openSync(archive, 'r');
    try {
      execFileSync(
        'docker',
        [
          'exec',
          '-i',
          container,
          'pg_restore',
          '-U',
          'supabase_admin',
          '--dbname',
          database,
          '--single-transaction',
          '--exit-on-error',
        ],
        { stdio: [input, 'pipe', 'pipe'], timeout: 120000, maxBuffer: 1024 * 1024 },
      );
    } finally {
      closeSync(input);
    }
    const restoreMs = Date.now() - started - backupMs;
    stage = 'data and schema verification';
    const restored: Inventory = JSON.parse(sql(container, database, inventorySQL(tables)));
    if (JSON.stringify(expected) !== JSON.stringify(restored))
      throw new Error(
        'Restored data, permissions or schema definitions differ from the backup snapshot.',
      );
    stage = 'permission and write verification';
    sql(container, database, verifyPermissionsSQL());
    report = {
      checkedAt: new Date().toISOString(),
      localOnly: true,
      sourceDatabase: 'postgres',
      schemas,
      consistentSnapshot: true,
      preservedOwnership: true,
      backupMs,
      restoreMs,
      verificationMs: Date.now() - started - backupMs - restoreMs,
      tables: expected.tables.map(({ schema, name, rows }) => ({ schema, name, rows })),
      fingerprint: createHash('sha256').update(JSON.stringify(expected)).digest('hex'),
      checks: [
        'exact row fingerprints',
        'RLS policies, grants, ownership, functions, constraints and triggers',
        'owner write and revision conflict',
        'snapshot version pinning and immutability',
        'viewer read-only',
        'workspace isolation',
        'anonymous denial',
      ],
    };
  } catch (error) {
    const diagnostic = (error as { stderr?: Buffer }).stderr?.toString() ?? '';
    const category = [
      'already exists',
      'does not exist',
      'permission denied',
      'must be owner',
      'must be able to SET ROLE',
      'not available',
      'violates',
      'extension',
    ].find((message) => diagnostic.includes(message));
    throw new Error(
      `Local recovery drill failed during ${stage}${category ? ` (${category})` : ''}. Source plans were not modified. Subprocess output is withheld because it can contain private data.`,
    );
  } finally {
    await reader?.close();
    try {
      if (created) {
        assertScratchDatabase(database);
        sql(container, 'postgres', `drop database ${identifier(database)} with (force);`);
      }
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }
  if (!report) throw new Error('Recovery verification did not produce evidence.');
  report.cleanupComplete = true;
  mkdirSync(join(directory, '.codex'), { recursive: true });
  const reportPath = join(directory, '.codex/recovery-drill-latest.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  console.log(
    `Local recovery drill passed. Scratch database and temporary archive removed.\nEvidence: ${reportPath}`,
  );
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  recoveryDrill().catch((error) => {
    // Do not emit subprocess errors, SQL, credentials or compensation payloads.
    console.error(
      error instanceof Error && !('status' in error)
        ? error.message
        : 'Local recovery command failed. Check Docker and local Supabase.',
    );
    process.exitCode = 1;
  });
}
