begin;
create table public.onboarding_reminder_preferences(
 business_id uuid primary key references public.personalized_workspace_setup(business_id) on delete cascade,
 user_id uuid not null references auth.users(id), enabled boolean not null default false,
 enabled_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.onboarding_reminder_deliveries(
 business_id uuid not null references public.onboarding_reminder_preferences(business_id) on delete cascade,
 stage integer not null check(stage between 1 and 4), user_id uuid not null references auth.users(id),
 state text not null check(state in ('claimed','sent','skipped','uncertain')),
 claimed_at timestamptz not null default now(), provider_id text,
 primary key(business_id,stage)
);
create index onboarding_reminders_enabled on public.onboarding_reminder_preferences(business_id) where enabled;
alter table public.onboarding_reminder_preferences enable row level security;
alter table public.onboarding_reminder_deliveries enable row level security;
revoke all on public.onboarding_reminder_preferences,public.onboarding_reminder_deliveries from public,anon,authenticated;
grant select on public.onboarding_reminder_preferences to authenticated;
create policy reminder_preferences_read on public.onboarding_reminder_preferences for select to authenticated
 using(public.has_business_role(business_id,array['owner','admin']));
grant select,insert,update on public.onboarding_reminder_preferences,public.onboarding_reminder_deliveries to service_role;

create function public.set_onboarding_reminders(p_business uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from public.business_members where business_id=p_business and user_id=u and role in ('owner','admin'))
 or not exists(select 1 from public.minimal_registration_drafts where business_id=p_business)
 or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null and email is not null) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 insert into public.onboarding_reminder_preferences(business_id,user_id,enabled) values(p_business,u,p_enabled)
 on conflict(business_id) do update set enabled=excluded.enabled,
  user_id=case when excluded.enabled then excluded.user_id else onboarding_reminder_preferences.user_id end,
  enabled_at=case when excluded.enabled and not onboarding_reminder_preferences.enabled then now() else onboarding_reminder_preferences.enabled_at end,updated_at=now();
end $$;
revoke all on function public.set_onboarding_reminders(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_onboarding_reminders(uuid,boolean) to authenticated;

-- The recipient and membership are checked again when claiming a delivery.
create function public.due_onboarding_reminders(p_hours integer[],p_limit integer default 100)
returns table(business_id uuid,user_id uuid,email text,slug text,stage integer,goals text[],task_states jsonb)
language sql security definer set search_path='' as $$
 select p.business_id,p.user_id,u.email::text,b.slug::text,d.stage,s.goals,s.task_states
 from public.onboarding_reminder_preferences p
 join public.personalized_workspace_setup s on s.business_id=p.business_id
 join public.businesses b on b.id=p.business_id and b.is_deleted=false
 join auth.users u on u.id=p.user_id and u.email_confirmed_at is not null and u.email is not null
 cross join lateral (select max(i)::integer stage from generate_subscripts(p_hours,1) i
  where greatest(s.updated_at,p.enabled_at)<=now()-make_interval(hours=>p_hours[i])) d
 where p.enabled and s.dashboard_dismissed_at is null and s.choice_made
 and exists(select 1 from public.minimal_registration_drafts r where r.business_id=p.business_id)
 and exists(select 1 from public.business_members m where m.business_id=p.business_id and m.user_id=p.user_id and m.role in ('owner','admin'))
 and exists(select 1 from unnest(s.goals) g where coalesce(s.task_states->>g,'')<>'deferred')
 and d.stage is not null and not exists(select 1 from public.onboarding_reminder_deliveries x where x.business_id=p.business_id and x.stage=d.stage)
 order by greatest(s.updated_at,p.enabled_at),p.business_id limit greatest(1,least(p_limit,500))
$$;
create function public.claim_onboarding_reminder(p_business uuid,p_user uuid,p_stage integer,p_hours integer[],p_goals text[],p_states jsonb,p_email text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.onboarding_reminder_preferences where business_id=p_business for update;
 if not exists(select 1 from public.due_onboarding_reminders(p_hours,500) d where d.business_id=p_business and d.user_id=p_user and d.stage=p_stage and d.goals=p_goals and d.task_states=p_states and d.email=p_email) then return false; end if;
 insert into public.onboarding_reminder_deliveries(business_id,user_id,stage,state)
 values(p_business,p_user,p_stage,'claimed') on conflict do nothing;
 return found;
end $$;
revoke all on function public.due_onboarding_reminders(integer[],integer),public.claim_onboarding_reminder(uuid,uuid,integer,integer[],text[],jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.due_onboarding_reminders(integer[],integer),public.claim_onboarding_reminder(uuid,uuid,integer,integer[],text[],jsonb,text) to service_role;

-- Signed unsubscribe links can only disable an existing enrollment for its recipient.
create function public.disable_onboarding_reminders(p_business uuid,p_user uuid) returns void
language sql security definer set search_path='' as $$
 update public.onboarding_reminder_preferences set enabled=false,updated_at=now()
 where business_id=p_business and user_id=p_user
$$;
revoke all on function public.disable_onboarding_reminders(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.disable_onboarding_reminders(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
