-- NULL is the pre-versioning snapshot interpretation (2.0.0). Existing rows need no rewrite.
alter table public.scenarios add column snapshot_engine_version text;
alter table public.scenarios add constraint snapshot_version_contract check (
  snapshot_engine_version is null or
  (kind = 'snapshot' and snapshot_engine_version in ('2.0.0', '2.0.1'))
);

create function public.clone_scenario_versioned(
  source_id uuid, expected_revision integer, new_name text, as_snapshot boolean, engine_version text
) returns public.scenarios
language plpgsql security definer set search_path = '' as $$
declare source public.scenarios; result public.scenarios; pinned_version text;
begin
  if engine_version is null or engine_version not in ('2.0.0', '2.0.1') then
    raise exception 'Unsupported calculation engine version';
  end if;
  select * into source from public.scenarios where id = source_id for share;
  if source.id is null or coalesce(private.workspace_role(source.workspace_id),'') not in ('owner','editor') then
    raise exception 'Not authorized';
  end if;
  if source.revision is distinct from expected_revision then
    raise exception 'REVISION_CONFLICT: reload the latest plan before copying';
  end if;
  if as_snapshot then
    pinned_version := case when source.kind = 'snapshot'
      then coalesce(source.snapshot_engine_version, '2.0.0') else engine_version end;
  end if;
  insert into public.scenarios(workspace_id,name,kind,inputs,snapshot_engine_version)
    values(source.workspace_id,trim(new_name),case when as_snapshot then 'snapshot' else 'plan' end,source.inputs,pinned_version)
    returning * into result;
  return result;
end $$;
revoke all on function public.clone_scenario_versioned(uuid,integer,text,boolean,text) from public;
grant execute on function public.clone_scenario_versioned(uuid,integer,text,boolean,text) to authenticated;

-- Older clients still use 2.0.0. Copies of an existing snapshot always retain its pinned version.
create or replace function public.clone_scenario(source_id uuid, expected_revision integer, new_name text, as_snapshot boolean default false)
returns public.scenarios language sql security definer set search_path = '' as $$
  select public.clone_scenario_versioned(source_id,expected_revision,new_name,as_snapshot,'2.0.0');
$$;

create or replace function private.scenario_audit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log(workspace_id,scenario_id,actor,action,revision,changes)
  values(new.workspace_id,new.id,auth.uid(),case when tg_op = 'INSERT' then case when new.kind = 'snapshot' then 'Snapshot created' else 'Plan created' end else 'Plan updated' end,new.revision,
    (case when tg_op = 'UPDATE' then jsonb_build_object('before',old.inputs,'after',new.inputs,'nameBefore',old.name,'nameAfter',new.name)
    else jsonb_build_object('after',new.inputs,'nameAfter',new.name) end)
    || case when new.kind = 'snapshot' then jsonb_build_object('snapshotEngineVersion',coalesce(new.snapshot_engine_version,'2.0.0')) else '{}'::jsonb end);
  return new;
end $$;
