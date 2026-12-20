-- Additive, no backfill. Only newly completed minimal registrations get setup preferences.
begin;
create table public.personalized_workspace_setup (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 goals text[] not null default '{}',
 choice_made boolean not null default false,
 task_states jsonb not null default '{}',
 version bigint not null default 1 check(version>0),
 updated_at timestamptz not null default now(),
 check(goals <@ array['inventory','bookings','website','online_bookings','payments','employees','communications']::text[]),
 check(jsonb_typeof(task_states)='object')
);
alter table public.personalized_workspace_setup enable row level security;
revoke all on public.personalized_workspace_setup from public,anon,authenticated;
grant select on public.personalized_workspace_setup to authenticated;
create policy setup_member_read on public.personalized_workspace_setup for select to authenticated
 using(public.is_business_member(business_id));

create function public.initialize_personalized_workspace_setup() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.business_id is not null then
  insert into public.personalized_workspace_setup(business_id) values(new.business_id) on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function public.initialize_personalized_workspace_setup() from public,anon,authenticated,service_role;
create trigger initialize_personalized_setup after insert or update of business_id on public.minimal_registration_drafts
 for each row execute function public.initialize_personalized_workspace_setup();

create function public.update_personalized_workspace_setup(p_business uuid,p_expected bigint,p_goals text[],p_task text,p_state text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.personalized_workspace_setup; allowed text[]:=array['inventory','bookings','website','online_bookings','payments','employees','communications'];
begin
 if auth.uid() is null or not exists(select 1 from public.business_members where business_id=p_business and user_id=auth.uid() and role in ('owner','admin')) then
  raise exception 'Workspace access denied' using errcode='42501';
 end if;
 if p_expected is null or p_expected<1 or (p_goals is not null and
  (not p_goals <@ allowed or array_position(p_goals,null) is not null or cardinality(p_goals)<>(select count(distinct g) from unnest(p_goals) g))) then
  raise exception 'Invalid setup preferences' using errcode='22023';
 end if;
 select * into s from public.personalized_workspace_setup where business_id=p_business for update;
 if not found then raise exception 'Setup unavailable' using errcode='42501'; end if;
 if s.version<>p_expected then raise exception 'Setup changed' using errcode='40001'; end if;
 if p_goals is not null and p_task is null and p_state is null then
  s.goals:=p_goals;s.choice_made:=true;
  select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into s.task_states
   from jsonb_each(s.task_states) where key=any(p_goals);
 elsif p_goals is null and p_task=any(s.goals) and p_state in ('opened','deferred','active') then
  if p_state='active' then s.task_states:=s.task_states-p_task;
  else s.task_states:=jsonb_set(s.task_states,array[p_task],to_jsonb(p_state)); end if;
 else raise exception 'Invalid setup change' using errcode='22023'; end if;
 update public.personalized_workspace_setup set goals=s.goals,choice_made=s.choice_made,task_states=s.task_states,
  version=version+1,updated_at=now() where business_id=p_business returning * into s;
 return jsonb_build_object('goals',s.goals,'choice_made',s.choice_made,'task_states',s.task_states,'version',s.version);
end $$;
revoke all on function public.update_personalized_workspace_setup(uuid,bigint,text[],text,text) from public,anon,authenticated,service_role;
grant execute on function public.update_personalized_workspace_setup(uuid,bigint,text[],text,text) to authenticated;
-- Existing workspaces can opt in explicitly. No legacy row is created by migration.
create function public.start_personalized_workspace_setup(p_business uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.business_members where business_id=p_business and user_id=auth.uid() and role in ('owner','admin')) then
  raise exception 'Workspace access denied' using errcode='42501';
 end if;
 insert into public.personalized_workspace_setup(business_id) values(p_business) on conflict do nothing;
end $$;
revoke all on function public.start_personalized_workspace_setup(uuid) from public,anon,authenticated,service_role;
grant execute on function public.start_personalized_workspace_setup(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
