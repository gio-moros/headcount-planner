import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { emptyInputs } from '../src/domain/sample';
const owner = '00000000-0000-4000-8000-000000000001',
  editor = '00000000-0000-4000-8000-000000000002',
  viewer = '00000000-0000-4000-8000-000000000003',
  outsider = '00000000-0000-4000-8000-000000000004';
let db: PGlite;
let workspace: string;
let scenario: string;
const acting = async (user: string) => {
  await db.exec('reset role; set role authenticated;');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
};
const call = async (sql: string, params: any[] = []) => db.query<any>(sql, params);
beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    "create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key,email text); create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; grant usage on schema auth to authenticated;",
  );
  for (const [id, email] of [
    [owner, 'owner@example.com'],
    [editor, 'editor@example.com'],
    [viewer, 'viewer@example.com'],
    [outsider, 'outsider@example.com'],
  ])
    await call('insert into auth.users values($1,$2)', [id, email]);
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/202611280001_planner.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/202611280002_planning_history.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/202611280005_snapshot_versions.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/202611280006_required_revisions.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/202611280008_compensation_engine.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/202612280009_accrual_engine.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/202612280010_closing_balances.sql', import.meta.url),
      'utf8',
    ),
  );
  await acting(owner);
  workspace = (
    await call('select public.create_workspace($1,$2) as id', [
      'Engineering',
      emptyInputs('2027-01-01'),
    ])
  ).rows[0].id;
  scenario = (await call('select id from public.scenarios')).rows[0].id;
}, 30000);
afterAll(async () => {
  await db?.close();
});
describe('PostgreSQL authorization and transactions', () => {
  it('creates workspace, owner and baseline atomically', async () => {
    await acting(owner);
    expect((await call('select * from public.workspaces')).rows).toHaveLength(1);
    expect((await call('select role from public.workspace_members')).rows[0].role).toBe('owner');
    expect((await call('select * from public.scenarios')).rows).toHaveLength(1);
  });
  it('isolates another workspace and rejects cross-workspace mutation', async () => {
    await acting(outsider);
    expect((await call('select * from public.scenarios')).rows).toHaveLength(0);
    await expect(
      call('select public.save_scenario($1,1,$2,$3)', [scenario, 'Attack', emptyInputs()]),
    ).rejects.toThrow('Not authorized');
    await call('select public.create_workspace($1,$2)', ['Other org', emptyInputs()]);
    expect((await call('select * from public.workspaces')).rows).toHaveLength(1);
    await acting(owner);
    expect((await call('select * from public.workspaces')).rows[0].id).toBe(workspace);
  });
  it('rolls back workspace creation when the baseline is invalid', async () => {
    await acting(owner);
    await expect(call('select public.create_workspace($1,$2)', ['Invalid', {}])).rejects.toThrow();
    expect((await call('select * from public.workspaces')).rows).toHaveLength(1);
  });
  it('lets only the invited authenticated email accept an invitation', async () => {
    await acting(owner);
    const id = (
      await call('select public.invite_member($1,$2,$3) as id', [
        workspace,
        'editor@example.com',
        'editor',
      ])
    ).rows[0].id;
    await acting(outsider);
    expect((await call('select * from public.my_invitations()')).rows).toHaveLength(0);
    await expect(call('select public.accept_invitation($1)', [id])).rejects.toThrow(
      'Invitation not found',
    );
    await acting(editor);
    expect((await call('select * from public.my_invitations()')).rows).toHaveLength(1);
    await call('select public.accept_invitation($1)', [id]);
    await expect(call('select public.accept_invitation($1)', [id])).rejects.toThrow();
  });
  it('allows editors to save and rejects a stale revision', async () => {
    await acting(editor);
    await expect(
      call('select public.save_scenario($1,null,$2,$3)', [
        scenario,
        'No revision',
        emptyInputs('2027-01-01'),
      ]),
    ).rejects.toThrow('REVISION_CONFLICT');
    const row = (
      await call('select to_jsonb(public.save_scenario($1,1,$2,$3)) as result', [
        scenario,
        'Editor revision',
        emptyInputs('2027-01-01'),
      ])
    ).rows[0].result;
    expect(row.revision).toBe(2);
    await expect(
      call('select public.save_scenario($1,1,$2,$3)', [scenario, 'Lost update', emptyInputs()]),
    ).rejects.toThrow('REVISION_CONFLICT');
  });
  it('blocks editors from inviting members or directly changing roles', async () => {
    await acting(editor);
    await expect(
      call('select public.invite_member($1,$2,$3)', [workspace, 'viewer@example.com', 'viewer']),
    ).rejects.toThrow('Only owners');
    await expect(
      call("update public.workspace_members set role='owner' where user_id=$1", [editor]),
    ).rejects.toThrow('permission denied');
  });
  it('allows viewers to read and blocks save, clone, and direct writes', async () => {
    await acting(owner);
    const id = (
      await call('select public.invite_member($1,$2,$3) as id', [
        workspace,
        'viewer@example.com',
        'viewer',
      ])
    ).rows[0].id;
    await acting(viewer);
    await call('select public.accept_invitation($1)', [id]);
    expect((await call('select * from public.scenarios')).rows).toHaveLength(1);
    await expect(
      call('select public.save_scenario($1,2,$2,$3)', [scenario, 'Viewer edit', emptyInputs()]),
    ).rejects.toThrow('Not authorized');
    await expect(
      call('select public.clone_scenario($1,2,$2,false)', [scenario, 'Viewer clone']),
    ).rejects.toThrow('Not authorized');
    await expect(
      call("update public.scenarios set name='Attack' where id=$1", [scenario]),
    ).rejects.toThrow('permission denied');
  });
  it('copies scenarios independently and protects snapshots', async () => {
    await acting(owner);
    const snap = (
      await call('select to_jsonb(public.clone_scenario($1,2,$2,true)) as result', [
        scenario,
        'Board snapshot',
      ])
    ).rows[0].result;
    const clone = (
      await call('select to_jsonb(public.clone_scenario($1,2,$2,false)) as result', [
        scenario,
        'Alternative',
      ])
    ).rows[0].result;
    const inputs = emptyInputs('2027-02-01');
    await call('select public.save_scenario($1,1,$2,$3)', [clone.id, 'Alternative', inputs]);
    expect(
      (await call('select inputs from public.scenarios where id=$1', [scenario])).rows[0].inputs
        .assumptions.startDate,
    ).toBe('2027-01-01');
    await expect(
      call('select public.save_scenario($1,1,$2,$3)', [snap.id, 'Changed', inputs]),
    ).rejects.toThrow('immutable');
    await db.exec('reset role');
    await expect(
      call("update public.scenarios set name='Direct change',revision=2 where id=$1", [snap.id]),
    ).rejects.toThrow('immutable');
  });
  it('pins calculation versions, preserves legacy copies and checks revision and role on the new RPC', async () => {
    await acting(owner);
    const copy = async (id: string, revision: number | null, snapshot = true, version = '2.0.1') =>
      (
        await call('select to_jsonb(public.clone_scenario_versioned($1,$2,$3,$4,$5)) as result', [
          id,
          revision,
          'Versioned copy',
          snapshot,
          version,
        ])
      ).rows[0].result;
    const current = await copy(scenario, 2);
    expect(current.snapshot_engine_version).toBe('2.0.1');
    expect((await copy(current.id, 1, true, '2.0.0')).snapshot_engine_version).toBe('2.0.1');
    expect((await copy(current.id, 1, false)).snapshot_engine_version).toBeNull();
    const audit = (
      await call('select changes from public.audit_log where scenario_id=$1', [current.id])
    ).rows[0];
    expect(audit.changes.snapshotEngineVersion).toBe('2.0.1');
    const previous = await copy(scenario, 2, true, '2.1.0');
    expect(previous.snapshot_engine_version).toBe('2.1.0');
    expect((await copy(previous.id, 1, true, '2.1.1')).snapshot_engine_version).toBe('2.1.0');
    const accrual = await copy(scenario, 2, true, '2.1.1');
    expect(accrual.snapshot_engine_version).toBe('2.1.1');
    expect((await copy(accrual.id, 1, true, '2.1.2')).snapshot_engine_version).toBe('2.1.1');
    expect((await copy(scenario, 2, true, '2.1.2')).snapshot_engine_version).toBe('2.1.2');
    expect((await copy(current.id, 1, true, '2.1.0')).snapshot_engine_version).toBe('2.0.1');
    await expect(copy(scenario, null)).rejects.toThrow('REVISION_CONFLICT');
    await expect(copy(scenario, 1)).rejects.toThrow('REVISION_CONFLICT');
    await expect(copy(scenario, 2, true, 'future')).rejects.toThrow('Unsupported calculation');
    await db.exec('reset role');
    const legacy = (
      await call(
        "insert into public.scenarios(workspace_id,name,kind,inputs) select workspace_id,'Unversioned historical review','snapshot',inputs from public.scenarios where id=$1 returning id",
        [scenario],
      )
    ).rows[0];
    await expect(
      call('update public.scenarios set snapshot_engine_version=$1 where id=$2', [
        '2.0.0',
        current.id,
      ]),
    ).rejects.toThrow('immutable');
    await acting(owner);
    expect((await copy(legacy.id, 1)).snapshot_engine_version).toBe('2.0.0');
    for (const user of [viewer, outsider]) {
      await acting(user);
      await expect(copy(scenario, 2)).rejects.toThrow('Not authorized');
    }
    await db.exec('reset role; set role anon');
    await expect(copy(scenario, 2)).rejects.toThrow('permission denied');
  });
  it('preserves the final owner and revokes access immediately', async () => {
    await acting(owner);
    await expect(
      call('select public.set_member_role($1,$2,$3)', [workspace, owner, 'viewer']),
    ).rejects.toThrow('retain an owner');
    await call('select public.set_member_role($1,$2,null)', [workspace, viewer]);
    await acting(viewer);
    expect((await call('select * from public.scenarios')).rows).toHaveLength(0);
  });
  it('keeps an immutable audit trail', async () => {
    await acting(owner);
    const rows = (await call('select * from public.audit_log')).rows;
    expect(rows.some((r) => r.action === 'Plan updated' && r.actor === editor)).toBe(true);
    expect(
      rows.find((r) => r.action === 'Plan updated' && r.actor === editor).changes.nameAfter,
    ).toBe('Editor revision');
    expect(rows.some((r) => r.action === 'Snapshot created')).toBe(true);
    await expect(
      call('delete from public.audit_log where workspace_id=$1', [workspace]),
    ).rejects.toThrow('permission denied');
  });
  it('protects captured baselines and progress history while allowing new records', async () => {
    await acting(owner);
    const source = emptyInputs('2027-01-01');
    source.baselines = [
      {
        id: 'b',
        name: 'Approved',
        capturedDate: '2027-01-01',
        engineVersion: '2.0.0',
        projects: [],
      },
    ];
    source.progressUpdates = [
      { id: 'u', estimateId: 'e', date: '2027-01-01', previous: 2, remaining: 1, note: 'Reviewed' },
    ];
    const created = (
      await call('select to_jsonb(public.create_scenario($1,$2,$3)) as result', [
        workspace,
        'History test',
        source,
      ])
    ).rows[0].result;
    const changed = structuredClone(source);
    changed.baselines![0]!.name = 'Rewritten';
    await expect(
      call('select public.save_scenario($1,1,$2,$3)', [created.id, 'History test', changed]),
    ).rejects.toThrow('immutable');
    const removed = structuredClone(source);
    removed.progressUpdates = [];
    await expect(
      call('select public.save_scenario($1,1,$2,$3)', [created.id, 'History test', removed]),
    ).rejects.toThrow('immutable');
    source.baselines.push({ ...source.baselines[0]!, id: 'b2', name: 'Next approval' });
    await call('select public.save_scenario($1,1,$2,$3)', [created.id, 'History test', source]);
    expect(
      (await call('select inputs from public.scenarios where id=$1', [created.id])).rows[0].inputs
        .baselines,
    ).toHaveLength(2);
  });
  it('atomically validates alternative source revision and workspace authorization', async () => {
    await acting(owner);
    const inputs = emptyInputs('2027-01-01');
    const source = (
      await call('select to_jsonb(public.create_scenario($1,$2,$3)) as result', [
        workspace,
        'Preview source',
        inputs,
      ])
    ).rows[0].result;
    await call('select public.save_scenario($1,1,$2,$3)', [source.id, 'Changed elsewhere', inputs]);
    await expect(
      call('select public.create_alternative($1,null,$2,$3)', [source.id, 'No revision', inputs]),
    ).rejects.toThrow('REVISION_CONFLICT');
    await expect(
      call('select public.create_alternative($1,1,$2,$3)', [source.id, 'Stale', inputs]),
    ).rejects.toThrow('REVISION_CONFLICT');
    await acting(outsider);
    await expect(
      call('select public.create_alternative($1,2,$2,$3)', [source.id, 'Unauthorized', inputs]),
    ).rejects.toThrow('Not authorized');
    await acting(editor);
    const alternative = (
      await call('select to_jsonb(public.create_alternative($1,2,$2,$3)) as result', [
        source.id,
        'Fresh',
        inputs,
      ])
    ).rows[0].result;
    expect(alternative.id).not.toBe(source.id);
    expect(alternative.workspace_id).toBe(workspace);
    expect(alternative.inputs).toEqual(inputs);
    expect(
      (await call('select revision from public.scenarios where id=$1', [source.id])).rows[0]
        .revision,
    ).toBe(2);
  });
});
