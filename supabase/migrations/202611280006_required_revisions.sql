-- SQL NULL comparisons must not bypass optimistic concurrency checks.
create or replace function public.save_scenario(scenario_id uuid, expected_revision integer, scenario_name text, scenario_inputs jsonb) returns public.scenarios
language plpgsql security definer set search_path = '' as $$
declare existing public.scenarios; result public.scenarios;
begin
  select * into existing from public.scenarios where id = scenario_id for update;
  if existing.id is null or coalesce(private.workspace_role(existing.workspace_id),'') not in ('owner','editor') then raise exception 'Not authorized'; end if;
  if existing.kind = 'snapshot' then raise exception 'Snapshots are immutable'; end if;
  if existing.revision is distinct from expected_revision then raise exception 'REVISION_CONFLICT: reload the latest plan before saving'; end if;
  update public.scenarios set inputs = scenario_inputs, name = trim(scenario_name), revision = revision + 1 where id = scenario_id returning * into result;
  return result;
end $$;

create or replace function public.create_alternative(source_id uuid, expected_revision integer, new_name text, scenario_inputs jsonb) returns public.scenarios
language plpgsql security definer set search_path = '' as $$
declare source public.scenarios; result public.scenarios; field text; item jsonb; ordinal bigint;
begin
  select * into source from public.scenarios where id = source_id for share;
  if source.id is null or coalesce(private.workspace_role(source.workspace_id),'') not in ('owner','editor') then raise exception 'Not authorized'; end if;
  if source.revision is distinct from expected_revision then raise exception 'REVISION_CONFLICT: reload and recalculate the preview'; end if;
  foreach field in array array['baselines','progressUpdates'] loop
    if scenario_inputs ? field and jsonb_typeof(scenario_inputs->field) <> 'array' then raise exception 'Planning history must be an array'; end if;
    for item, ordinal in select value, ordinality from jsonb_array_elements(coalesce(source.inputs->field,'[]'::jsonb)) with ordinality loop
      if item is distinct from scenario_inputs->field->((ordinal - 1)::integer) then raise exception 'Planning history is immutable; append a new record'; end if;
    end loop;
  end loop;
  insert into public.scenarios(workspace_id,name,kind,inputs) values(source.workspace_id,trim(new_name),'plan',scenario_inputs) returning * into result;
  return result;
end $$;
