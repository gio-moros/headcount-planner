-- Preserve historical reviews and accept plans with unrounded closing FTE.
alter table public.scenarios drop constraint snapshot_version_contract;
alter table public.scenarios add constraint snapshot_version_contract check (
  snapshot_engine_version is null or
  (kind = 'snapshot' and snapshot_engine_version in ('2.0.0', '2.0.1', '2.1.0', '2.1.1', '2.1.2'))
);

create or replace function public.clone_scenario_versioned(
  source_id uuid, expected_revision integer, new_name text, as_snapshot boolean, engine_version text
) returns public.scenarios
language plpgsql security definer set search_path = '' as $$
declare source public.scenarios; result public.scenarios; pinned_version text;
begin
  if engine_version is null or engine_version not in ('2.0.0', '2.0.1', '2.1.0', '2.1.1', '2.1.2') then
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
