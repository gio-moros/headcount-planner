-- Preserve captured delivery baselines and progress history across revision-checked saves.
-- The existing scenario guard still enforces snapshots, workspace roles and revisions.
create function private.planning_history_guard() returns trigger
language plpgsql set search_path = '' as $$
declare field text; previous jsonb; incoming jsonb; item jsonb; ordinal bigint;
begin
  foreach field in array array['baselines','progressUpdates'] loop
    previous := coalesce(old.inputs->field, '[]'::jsonb);
    incoming := coalesce(new.inputs->field, '[]'::jsonb);
    if jsonb_typeof(previous) <> 'array' or jsonb_typeof(incoming) <> 'array' then
      raise exception 'Planning history must be an array';
    end if;
    if jsonb_array_length(incoming) < jsonb_array_length(previous) then
      raise exception 'Planning history is immutable; append a new record';
    end if;
    for item, ordinal in select value, ordinality from jsonb_array_elements(previous) with ordinality loop
      if item is distinct from incoming->((ordinal - 1)::integer) then
        raise exception 'Planning history is immutable; append a new record';
      end if;
    end loop;
  end loop;
  return new;
end $$;
create trigger planning_history_guard before update on public.scenarios
for each row execute function private.planning_history_guard();

-- Validate the preview source under a lock, then save the alternative in the same transaction.
create function public.create_alternative(source_id uuid, expected_revision integer, new_name text, scenario_inputs jsonb) returns public.scenarios
language plpgsql security definer set search_path = '' as $$
declare source public.scenarios; result public.scenarios; field text; item jsonb; ordinal bigint;
begin
  select * into source from public.scenarios where id = source_id for share;
  if source.id is null or coalesce(private.workspace_role(source.workspace_id),'') not in ('owner','editor') then raise exception 'Not authorized'; end if;
  if source.revision <> expected_revision then raise exception 'REVISION_CONFLICT: reload and recalculate the preview'; end if;
  foreach field in array array['baselines','progressUpdates'] loop
    if scenario_inputs ? field and jsonb_typeof(scenario_inputs->field) <> 'array' then raise exception 'Planning history must be an array'; end if;
    for item, ordinal in select value, ordinality from jsonb_array_elements(coalesce(source.inputs->field,'[]'::jsonb)) with ordinality loop
      if item is distinct from scenario_inputs->field->((ordinal - 1)::integer) then raise exception 'Planning history is immutable; append a new record'; end if;
    end loop;
  end loop;
  insert into public.scenarios(workspace_id,name,kind,inputs) values(source.workspace_id,trim(new_name),'plan',scenario_inputs) returning * into result;
  return result;
end $$;
revoke all on function public.create_alternative(uuid,integer,text,jsonb) from public;
grant execute on function public.create_alternative(uuid,integer,text,jsonb) to authenticated;
