create schema if not exists private;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  created_at timestamptz not null default now()
);
create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('owner','editor','viewer')),
  primary key (workspace_id,user_id)
);
create table public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (email = lower(trim(email)) and email like '%@%.%'),
  role text not null check (role in ('editor','viewer')),
  created_at timestamptz not null default now(),
  unique (workspace_id,email)
);
create table public.scenarios (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  kind text not null default 'plan' check (kind in ('plan','snapshot')),
  revision integer not null default 1 check (revision > 0),
  inputs jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scenario_shape check (
    jsonb_typeof(inputs) = 'object' and
    inputs ?& array['teams','positions','changes','projects','estimates','expenses','assumptions'] and
    jsonb_typeof(inputs->'teams') = 'array' and jsonb_typeof(inputs->'positions') = 'array' and
    jsonb_typeof(inputs->'changes') = 'array' and jsonb_typeof(inputs->'projects') = 'array' and
    jsonb_typeof(inputs->'estimates') = 'array' and jsonb_typeof(inputs->'expenses') = 'array' and
    jsonb_typeof(inputs->'assumptions') = 'object'
  )
);
create index scenarios_workspace_idx on public.scenarios(workspace_id);
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  scenario_id uuid references public.scenarios(id) on delete set null,
  actor uuid references auth.users(id) on delete set null,
  action text not null,
  changes jsonb not null default '{}'::jsonb,
  revision integer,
  at timestamptz not null default now()
);
create index audit_workspace_idx on public.audit_log(workspace_id, at desc);

create function private.workspace_role(target uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.workspace_members where workspace_id = target and user_id = auth.uid()
$$;
revoke all on function private.workspace_role(uuid) from public;
grant usage on schema private to authenticated;
grant execute on function private.workspace_role(uuid) to authenticated;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invitations enable row level security;
alter table public.scenarios enable row level security;
alter table public.audit_log enable row level security;
create policy workspace_read on public.workspaces for select to authenticated using (private.workspace_role(id) is not null);
create policy members_read on public.workspace_members for select to authenticated using (private.workspace_role(workspace_id) is not null);
create policy invitations_read on public.workspace_invitations for select to authenticated using (private.workspace_role(workspace_id) = 'owner');
create policy scenarios_read on public.scenarios for select to authenticated using (private.workspace_role(workspace_id) is not null);
create policy audit_read on public.audit_log for select to authenticated using (private.workspace_role(workspace_id) is not null);
revoke all on public.workspaces, public.workspace_members, public.workspace_invitations, public.scenarios, public.audit_log from anon, authenticated;
grant select on public.workspaces, public.workspace_members, public.workspace_invitations, public.scenarios, public.audit_log to authenticated;

create function private.scenario_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.kind = 'snapshot' then raise exception 'Snapshots are immutable'; end if;
    if new.id <> old.id or new.workspace_id <> old.workspace_id or new.kind <> old.kind then raise exception 'Scenario identity is immutable'; end if;
    if new.revision <> old.revision + 1 then raise exception 'Revision must increment by one'; end if;
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger scenario_guard before update on public.scenarios for each row execute function private.scenario_guard();
create function private.scenario_audit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log(workspace_id,scenario_id,actor,action,revision,changes)
  values(new.workspace_id,new.id,auth.uid(),case when tg_op = 'INSERT' then case when new.kind = 'snapshot' then 'Snapshot created' else 'Plan created' end else 'Plan updated' end,new.revision,
    case when tg_op = 'UPDATE' then jsonb_build_object('before',old.inputs,'after',new.inputs,'nameBefore',old.name,'nameAfter',new.name)
    else jsonb_build_object('after',new.inputs,'nameAfter',new.name) end);
  return new;
end $$;
create trigger scenario_audit after insert or update on public.scenarios for each row execute function private.scenario_audit();

create function public.create_workspace(workspace_name text, initial_inputs jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target uuid; user_email text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select email into user_email from auth.users where id = auth.uid();
  insert into public.workspaces(name) values(trim(workspace_name)) returning id into target;
  insert into public.workspace_members(workspace_id,user_id,email,role) values(target,auth.uid(),user_email,'owner');
  insert into public.scenarios(workspace_id,name,inputs) values(target,'Baseline',initial_inputs);
  return target;
end $$;

create function public.save_scenario(scenario_id uuid, expected_revision integer, scenario_name text, scenario_inputs jsonb) returns public.scenarios
language plpgsql security definer set search_path = '' as $$
declare existing public.scenarios; result public.scenarios;
begin
  select * into existing from public.scenarios where id = scenario_id for update;
  if existing.id is null or coalesce(private.workspace_role(existing.workspace_id),'') not in ('owner','editor') then raise exception 'Not authorized'; end if;
  if existing.kind = 'snapshot' then raise exception 'Snapshots are immutable'; end if;
  if existing.revision <> expected_revision then raise exception 'REVISION_CONFLICT: reload the latest plan before saving'; end if;
  update public.scenarios set inputs = scenario_inputs, name = trim(scenario_name), revision = revision + 1 where id = scenario_id returning * into result;
  return result;
end $$;

create function public.clone_scenario(source_id uuid, expected_revision integer, new_name text, as_snapshot boolean default false) returns public.scenarios
language plpgsql security definer set search_path = '' as $$
declare source public.scenarios; result public.scenarios;
begin
  select * into source from public.scenarios where id = source_id for share;
  if source.id is null or coalesce(private.workspace_role(source.workspace_id),'') not in ('owner','editor') then raise exception 'Not authorized'; end if;
  if source.revision <> expected_revision then raise exception 'REVISION_CONFLICT: reload the latest plan before copying'; end if;
  insert into public.scenarios(workspace_id,name,kind,inputs) values(source.workspace_id,trim(new_name),case when as_snapshot then 'snapshot' else 'plan' end,source.inputs) returning * into result;
  return result;
end $$;

create function public.invite_member(target_workspace uuid, invited_email text, invited_role text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare invitation_id uuid;
begin
  if private.workspace_role(target_workspace) is distinct from 'owner' then raise exception 'Only owners can invite members'; end if;
  if invited_role not in ('editor','viewer') then raise exception 'Invalid invitation role'; end if;
  if exists(select 1 from public.workspace_members where workspace_id = target_workspace and lower(email) = lower(trim(invited_email))) then raise exception 'This person is already a member'; end if;
  insert into public.workspace_invitations(workspace_id,email,role) values(target_workspace,lower(trim(invited_email)),invited_role)
  on conflict (workspace_id,email) do update set role = excluded.role returning id into invitation_id;
  insert into public.audit_log(workspace_id,actor,action) values(target_workspace,auth.uid(),'Invitation created');
  return invitation_id;
end $$;
create function public.my_invitations() returns table(id uuid, workspace_name text, role text)
language sql stable security definer set search_path = '' as $$
  select i.id,w.name,i.role from public.workspace_invitations i join public.workspaces w on w.id = i.workspace_id
  where i.email = (select lower(email) from auth.users where auth.users.id = auth.uid())
$$;
create function public.accept_invitation(invitation_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare invitation public.workspace_invitations;
begin
  select * into invitation from public.workspace_invitations where id = invitation_id for update;
  if invitation.id is null or invitation.email is distinct from (select lower(email) from auth.users where id = auth.uid()) then raise exception 'Invitation not found for this account'; end if;
  insert into public.workspace_members(workspace_id,user_id,email,role) values(invitation.workspace_id,auth.uid(),invitation.email,invitation.role)
  on conflict (workspace_id,user_id) do nothing;
  delete from public.workspace_invitations where id = invitation_id;
  insert into public.audit_log(workspace_id,actor,action) values(invitation.workspace_id,auth.uid(),'Invitation accepted');
  return invitation.workspace_id;
end $$;
create function public.revoke_invitation(invitation_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  select workspace_id into target from public.workspace_invitations where id = invitation_id;
  if private.workspace_role(target) is distinct from 'owner' then raise exception 'Not authorized'; end if;
  delete from public.workspace_invitations where id = invitation_id;
  insert into public.audit_log(workspace_id,actor,action) values(target,auth.uid(),'Invitation revoked');
end $$;
create function public.set_member_role(target_workspace uuid, target_user uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.workspaces where id = target_workspace for update;
  if private.workspace_role(target_workspace) is distinct from 'owner' then raise exception 'Only owners can change membership'; end if;
  if new_role is not null and new_role not in ('owner','editor','viewer') then raise exception 'Invalid role'; end if;
  if (select role from public.workspace_members where workspace_id = target_workspace and user_id = target_user) = 'owner'
    and new_role is distinct from 'owner'
    and (select count(*) from public.workspace_members where workspace_id = target_workspace and role = 'owner') <= 1 then raise exception 'The workspace must retain an owner'; end if;
  if new_role is null then delete from public.workspace_members where workspace_id = target_workspace and user_id = target_user;
  else update public.workspace_members set role = new_role where workspace_id = target_workspace and user_id = target_user; end if;
  insert into public.audit_log(workspace_id,actor,action) values(target_workspace,auth.uid(),'Membership updated');
end $$;

revoke all on function public.create_workspace(text,jsonb), public.save_scenario(uuid,integer,text,jsonb), public.clone_scenario(uuid,integer,text,boolean), public.invite_member(uuid,text,text), public.my_invitations(), public.accept_invitation(uuid), public.revoke_invitation(uuid), public.set_member_role(uuid,uuid,text) from public;
grant execute on function public.create_workspace(text,jsonb), public.save_scenario(uuid,integer,text,jsonb), public.clone_scenario(uuid,integer,text,boolean), public.invite_member(uuid,text,text), public.my_invitations(), public.accept_invitation(uuid), public.revoke_invitation(uuid), public.set_member_role(uuid,uuid,text) to authenticated;

create function public.create_scenario(target_workspace uuid, scenario_name text, scenario_inputs jsonb) returns public.scenarios
language plpgsql security definer set search_path = '' as $$
declare result public.scenarios;
begin
  if coalesce(private.workspace_role(target_workspace),'') not in ('owner','editor') then raise exception 'Not authorized'; end if;
  insert into public.scenarios(workspace_id,name,inputs) values(target_workspace,trim(scenario_name),scenario_inputs) returning * into result;
  return result;
end $$;
revoke all on function public.create_scenario(uuid,text,jsonb) from public;
grant execute on function public.create_scenario(uuid,text,jsonb) to authenticated;
