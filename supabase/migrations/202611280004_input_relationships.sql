-- JSON Schema cannot express references, temporal relationships or capacity reservations.
-- Validate them before every aggregate insert/update, including direct privileged writes.
create function private.validate_scenario_relationships() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  s jsonb := new.inputs;
  entry jsonb;
  parent jsonb;
  collection record;
  ref record;
begin
  if not extensions.jsonb_matches_schema(private.scenario_contract_v1(), s) then
    raise exception 'INVALID_SCENARIO: invalid field type, required value, date or numeric range';
  end if;
  -- Older plans may use the stable starter theme IDs without a stored theme directory.
  if not (s ? 'projectThemes') then
    s := jsonb_set(s, '{projectThemes}', '[{"id":"theme-protect-revenue"},{"id":"theme-revenue-generator"},{"id":"theme-growth"},{"id":"theme-efficiency"},{"id":"theme-risk"},{"id":"theme-enablement"}]');
  end if;
  for collection in
    select key, value from jsonb_each(s) where jsonb_typeof(value) = 'array'
    union all select 'roleDefaults', s #> '{assumptions,roleDefaults}'
  loop
    if exists(select 1 from jsonb_array_elements(collection.value) x group by x->>'id' having count(*) > 1) then
      raise exception 'INVALID_SCENARIO: duplicate IDs in %', collection.key;
    end if;
    if exists(select 1 from jsonb_array_elements(collection.value) x where (x ? 'name' and btrim(x->>'name') = '' and collection.key <> 'positions') or (x ? 'role' and btrim(x->>'role') = '')) then
      raise exception 'INVALID_SCENARIO: a name or role is blank';
    end if;
  end loop;
  for ref in select * from (values
    ('positions','teamId','teams'), ('changes','positionId','positions'), ('changes','teamId','teams'),
    ('estimates','teamId','teams'), ('estimates','projectId','projects'),
    ('expenses','teamId','teams'), ('expenses','projectId','projects'),
    ('allocations','teamId','teams'), ('allocations','projectId','projects'), ('allocations','positionId','positions'),
    ('milestones','projectId','projects'), ('milestones','teamId','teams'),
    ('teams','departmentId','departments'), ('projects','initiativeId','initiatives'),
    ('projects','businessUnitId','businessUnits'), ('projects','themeId','projectThemes'),
    ('portfolioViews','departmentId','departments'), ('portfolioViews','initiativeId','initiatives'),
    ('portfolioViews','businessUnitId','businessUnits'), ('portfolioViews','themeId','projectThemes'),
    ('teamAvailability','teamId','teams'), ('capacityExceptions','positionId','positions'),
    ('dependencies','projectId','projects'), ('dependencies','teamId','teams'),
    ('dependencies','predecessorProjectId','projects'), ('dependencies','predecessorTeamId','teams'),
    ('dependencies','predecessorMilestoneId','milestones')
  ) refs(source, field, target)
  loop
    if exists (
      select 1 from jsonb_array_elements(s->ref.source) x
      where nullif(x->>ref.field, '') is not null
      and not exists(select 1 from jsonb_array_elements(s->ref.target) y where y->>'id' = x->>ref.field)
    ) then raise exception 'INVALID_SCENARIO: %.% references an unknown %', ref.source, ref.field, ref.target; end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(s->'teams') x where nullif(x->>'code','') is not null group by x->>'code' having count(*) > 1) then
    raise exception 'INVALID_SCENARIO: duplicate team code';
  end if;
  foreach entry in array array[s->'businessUnits', s->'projectThemes'] loop
    if exists(select 1 from jsonb_array_elements(entry) x where x ? 'name' group by lower(btrim(x->>'name')) having count(*) > 1) then
      raise exception 'INVALID_SCENARIO: duplicate business unit or theme name';
    end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(s->'estimates') x group by x->>'projectId',x->>'teamId' having count(*) > 1)
    or exists(select 1 from jsonb_array_elements(s->'changes') x group by x->>'positionId',x->>'effectiveDate' having count(*) > 1)
    or exists(select 1 from jsonb_array_elements(s->'teamAvailability') x group by x->>'teamId',x->>'month' having count(*) > 1) then
    raise exception 'INVALID_SCENARIO: duplicate estimate, effective change or availability override';
  end if;
  for collection in select key,value from jsonb_each(s) where key in ('positions','expenses','allocations','capacityExceptions') loop
    if exists(select 1 from jsonb_array_elements(collection.value) x where x->>'endDate' < x->>'startDate') then
      raise exception 'INVALID_SCENARIO: end date precedes start date';
    end if;
  end loop;
  if right(s #>> '{assumptions,startDate}', 2) <> '01' then raise exception 'INVALID_SCENARIO: forecast must start on the first of a month'; end if;
  if s #>> '{assumptions,statusDate}' < s #>> '{assumptions,startDate}' or
     (s #>> '{assumptions,statusDate}')::date >= (s #>> '{assumptions,startDate}')::date + make_interval(months => (s #>> '{assumptions,horizonMonths}')::int) then
    raise exception 'INVALID_SCENARIO: review date must fall within the forecast horizon';
  end if;
  for entry in select value from jsonb_array_elements(s->'projects') loop
    if entry->>'deadline' < entry->>'startDate' then raise exception 'INVALID_SCENARIO: deadline precedes project start'; end if;
    if entry->>'primaryTeamId' is not null and not exists(select 1 from jsonb_array_elements(s->'estimates') e where e->>'projectId' = entry->>'id' and e->>'teamId' = entry->>'primaryTeamId') then
      raise exception 'INVALID_SCENARIO: primary team needs a project estimate';
    end if;
  end loop;
  for entry in select value from jsonb_array_elements(s->'estimates') loop
    if (entry->>'optimistic')::numeric > (entry->>'personWeeks')::numeric or (entry->>'pessimistic')::numeric < (entry->>'personWeeks')::numeric then
      raise exception 'INVALID_SCENARIO: estimate ranges must bracket expected effort';
    end if;
    if entry->>'reviewedDate' > coalesce(s #>> '{assumptions,statusDate}',s #>> '{assumptions,startDate}') then
      raise exception 'INVALID_SCENARIO: estimate review follows the scenario review date';
    end if;
  end loop;
  for entry in select value from jsonb_array_elements(s->'milestones') loop
    select value into parent from jsonb_array_elements(s->'projects') where value->>'id' = entry->>'projectId';
    if entry->>'targetDate' < parent->>'startDate' or entry->>'targetDate' > parent->>'deadline' or entry->>'completedDate' < parent->>'startDate' then
      raise exception 'INVALID_SCENARIO: milestone date is outside its project timeline';
    end if;
    if (entry->>'status' = 'complete') <> (entry->>'completedDate' is not null) then
      raise exception 'INVALID_SCENARIO: milestone completion status and date disagree';
    end if;
    if entry->>'teamId' is not null and not exists(select 1 from jsonb_array_elements(s->'estimates') e where e->>'projectId' = entry->>'projectId' and e->>'teamId' = entry->>'teamId') then
      raise exception 'INVALID_SCENARIO: milestone team needs a project estimate';
    end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(s->'capacityExceptions') a, jsonb_array_elements(s->'capacityExceptions') b
    where a->>'id' <> b->>'id' and a->>'positionId' = b->>'positionId' and a->>'startDate' <= b->>'endDate' and a->>'endDate' >= b->>'startDate') then
    raise exception 'INVALID_SCENARIO: capacity exceptions overlap';
  end if;
  for entry in select value from jsonb_array_elements(s->'allocations') loop
    if not exists(select 1 from jsonb_array_elements(s->'estimates') e where e->>'projectId' = entry->>'projectId' and e->>'teamId' = entry->>'teamId') then
      raise exception 'INVALID_SCENARIO: resource assignment needs a team estimate';
    end if;
    if not exists(select 1 from jsonb_array_elements(s->'positions') p where p->>'id' = entry->>'positionId' and p->>'teamId' = entry->>'teamId')
      and not exists(select 1 from jsonb_array_elements(s->'changes') c where c->>'positionId' = entry->>'positionId' and c->>'teamId' = entry->>'teamId') then
      raise exception 'INVALID_SCENARIO: assigned position has no membership or transfer to this team';
    end if;
  end loop;
  -- Evaluate reservation boundaries, rather than every day of an unbounded employment period.
  if exists (
    with positions as (select value p from jsonb_array_elements(s->'positions') where value->>'status' <> 'proposal'),
    changes as (select value c from jsonb_array_elements(s->'changes')),
    assignments as (
      select a, p->>'startDate' project_start from jsonb_array_elements(s->'allocations') a
      join jsonb_array_elements(s->'projects') p on p->>'id' = a->>'projectId' and not (p->>'archived')::boolean
      join jsonb_array_elements(s->'estimates') e on e->>'projectId' = a->>'projectId' and e->>'teamId' = a->>'teamId' and e->>'allocationMode' = 'manual'
    ), boundaries as (
      select p->>'id' position_id, p->>'startDate' as plan_day from positions
      union select a->>'positionId', a->>'startDate' from assignments
      union select a->>'positionId', project_start from assignments
      union select c->>'positionId', c->>'effectiveDate' from changes
    ), reservations as (
      select b.position_id,b.plan_day,sum((a->>'fraction')::numeric) fraction from boundaries b
      join positions on p->>'id' = b.position_id and p->>'startDate' <= b.plan_day and (p->>'endDate' is null or p->>'endDate' >= b.plan_day)
      join assignments on a->>'positionId' = b.position_id and a->>'startDate' <= b.plan_day and (a->>'endDate' is null or a->>'endDate' >= b.plan_day) and project_start <= b.plan_day
        and a->>'teamId' = coalesce((select c->>'teamId' from changes where c->>'positionId' = b.position_id and c ? 'teamId' and c->>'effectiveDate' <= b.plan_day order by c->>'effectiveDate' desc limit 1),p->>'teamId')
      group by b.position_id,b.plan_day
    ) select 1 from reservations where fraction > 1.00000001
  ) then raise exception 'INVALID_SCENARIO: overlapping resource reservations exceed 100%%'; end if;
  for entry in select value from jsonb_array_elements(s->'dependencies') loop
    if entry->>'predecessorTeamId' is not null and entry->>'predecessorMilestoneId' is not null then
      raise exception 'INVALID_SCENARIO: choose a predecessor team or milestone';
    end if;
    parent := null;
    if entry->>'predecessorMilestoneId' is not null then
      select value into parent from jsonb_array_elements(s->'milestones') where value->>'id' = entry->>'predecessorMilestoneId';
      if parent->>'projectId' <> entry->>'predecessorProjectId' then raise exception 'INVALID_SCENARIO: predecessor milestone belongs to another project'; end if;
    end if;
    if not exists(select 1 from jsonb_array_elements(s->'estimates') e where e->>'projectId' = entry->>'projectId' and e->>'teamId' = entry->>'teamId')
      or not exists(select 1 from jsonb_array_elements(s->'estimates') e where e->>'projectId' = entry->>'predecessorProjectId' and (coalesce(parent->>'teamId',entry->>'predecessorTeamId') is null or e->>'teamId' = coalesce(parent->>'teamId',entry->>'predecessorTeamId'))) then
      raise exception 'INVALID_SCENARIO: dependency requires target and predecessor team estimates';
    end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(s->'dependencies') d group by d->>'projectId',d->>'teamId',d->>'predecessorProjectId',d->>'predecessorTeamId',d->>'predecessorMilestoneId' having count(*) > 1) then
    raise exception 'INVALID_SCENARIO: duplicate dependency';
  end if;
  if exists (
    with recursive edges(a,b) as (
      select jsonb_build_array(d->>'projectId',d->>'teamId'), jsonb_build_array(e->>'projectId',e->>'teamId')
      from jsonb_array_elements(s->'dependencies') d
      left join jsonb_array_elements(s->'milestones') m on m->>'id' = d->>'predecessorMilestoneId'
      join jsonb_array_elements(s->'estimates') e on e->>'projectId' = d->>'predecessorProjectId'
        and (coalesce(m->>'teamId',d->>'predecessorTeamId') is null or e->>'teamId' = coalesce(m->>'teamId',d->>'predecessorTeamId'))
      where coalesce(m->>'status','') <> 'complete'
    ), reach(a,b) as (
      select a,b from edges union select r.a,e.b from reach r join edges e on r.b = e.a
    ) select 1 from reach where a = b
  ) then raise exception 'INVALID_SCENARIO: dependencies contain a cycle'; end if;
  return new;
end $$;
revoke all on function private.validate_scenario_relationships() from public;
create trigger scenario_input_relationships before insert or update on public.scenarios
for each row execute function private.validate_scenario_relationships();
