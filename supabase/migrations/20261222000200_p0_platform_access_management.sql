begin;

-- Administrative controls are separate from billing-owned entitlement rows.
create table public.platform_access_controls(
 business_id uuid primary key references public.businesses(id) on delete restrict,
 suspended boolean not null default false,
 grant_plan text check(grant_plan in ('growth','scale')),
 grant_starts_at timestamptz, grant_ends_at timestamptz,
 capability_overrides jsonb not null default '{}' check(jsonb_typeof(capability_overrides)='object'),
 version integer not null default 0,
 updated_at timestamptz not null default now(), updated_by uuid references auth.users(id),
 check(grant_plan is not null or (grant_starts_at is null and grant_ends_at is null)),
 check(grant_ends_at is null or grant_ends_at>grant_starts_at)
);
create table public.platform_access_audit(
 id bigint generated always as identity primary key,
 business_id uuid not null references public.businesses(id) on delete restrict,
 actor_id uuid not null references auth.users(id), occurred_at timestamptz not null default now(),
 reason text not null check(length(btrim(reason))>=5), action text not null,
 previous_state jsonb not null,new_state jsonb not null
);
alter table public.platform_access_controls enable row level security;
alter table public.platform_access_audit enable row level security;
revoke all on public.platform_access_controls,public.platform_access_audit from public,anon,authenticated,service_role;
grant select on public.platform_access_controls,public.platform_access_audit to service_role;

create function public.p0_access_audit_immutable() returns trigger
language plpgsql set search_path='' as $$
begin raise exception 'Access audit is immutable' using errcode='42501'; end $$;
revoke all on function public.p0_access_audit_immutable() from public,anon,authenticated;
create trigger platform_access_audit_immutable before update or delete on public.platform_access_audit
 for each row execute function public.p0_access_audit_immutable();

-- Keep the existing paid/legacy resolver intact beneath the overlay.
alter function public.p0_effective_entitlement_plan(uuid) rename to p0_base_entitlement_plan;
create function public.p0_effective_entitlement_plan(b uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare c public.platform_access_controls;
begin
 select * into c from public.platform_access_controls where business_id=b;
 if coalesce(c.suspended,false) or exists(select 1 from public.business_entitlements where business_id=b and status='suspended')
 then return null; end if;
 if c.grant_plan is not null and c.grant_starts_at<=now()
    and (c.grant_ends_at is null or c.grant_ends_at>now()) then return c.grant_plan; end if;
 return public.p0_base_entitlement_plan(b);
end $$;
revoke all on function public.p0_effective_entitlement_plan(uuid),public.p0_base_entitlement_plan(uuid) from public,anon,authenticated,service_role;
grant execute on function public.p0_effective_entitlement_plan(uuid) to service_role;

-- Only these capabilities have independently enforceable overrides. Provider
-- readiness, role, consent, quotas and security controls still apply.
create function public.p0_override_capabilities() returns text[]
language sql immutable set search_path='' as $$
 select array['timekeeping','advanced_team_permissions','advanced_reporting',
              'advanced_marketing_analytics']::text[]
$$;
revoke all on function public.p0_override_capabilities() from public,anon,authenticated;

alter function public.p0_feature_allowed(uuid,text) rename to p0_base_feature_allowed;
create function public.p0_feature_allowed(b uuid,f text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare p text; ov jsonb;
begin
 p:=public.p0_effective_entitlement_plan(b);
 if p is null then return false; end if;
 if f=any(public.p0_override_capabilities()) then
  select capability_overrides into ov from public.platform_access_controls where business_id=b;
  if ov ? f then return (ov->>f)::boolean; end if;
 end if;
 if f='advanced_reporting' then return p in ('pilot','scale'); end if;
 return public.p0_base_feature_allowed(b,f);
end $$;
revoke all on function public.p0_feature_allowed(uuid,text),public.p0_base_feature_allowed(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.p0_feature_allowed(uuid,text) to service_role;

create function public.platform_access_snapshot(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c public.platform_access_controls; p text; active_grant boolean;
begin
 if auth.role() is distinct from 'service_role' and not public.platform_admin_entitlement_verified()
    and public.is_business_member(p_business_id) is not true
    and not exists(select 1 from public.businesses where id=p_business_id and owner_user_id=auth.uid())
 then raise exception 'Workspace access required' using errcode='42501'; end if;
 select * into c from public.platform_access_controls where business_id=p_business_id;
 p:=public.p0_effective_entitlement_plan(p_business_id);
 active_grant:=c.grant_plan is not null and c.grant_starts_at<=now()
  and (c.grant_ends_at is null or c.grant_ends_at>now()) and p is not null;
 return jsonb_build_object('plan',p,'suspended',coalesce(c.suspended,false) or exists(
  select 1 from public.business_entitlements where business_id=p_business_id and status='suspended'),
  'complimentary',coalesce(active_grant,false),'grant_ends_at',case when active_grant then c.grant_ends_at end,
  'overrides',case when p is null then '{}'::jsonb else coalesce(c.capability_overrides,'{}'::jsonb) end);
end $$;
revoke all on function public.platform_access_snapshot(uuid) from public,anon;
grant execute on function public.platform_access_snapshot(uuid) to authenticated,service_role;

-- Restrict existing tenant RLS policies without granting any new access.
create function public.p0_workspace_not_suspended(b uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select 1 from public.platform_access_controls where business_id=b and suspended)
 and not exists(select 1 from public.business_entitlements where business_id=b and status='suspended')
$$;
revoke all on function public.p0_workspace_not_suspended(uuid) from public,anon;
grant execute on function public.p0_workspace_not_suspended(uuid) to authenticated,service_role;
do $$
declare t record;
begin
 for t in select n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  join pg_attribute a on a.attrelid=c.oid and a.attname='business_id' and not a.attisdropped
  where n.nspname='public' and c.relkind='r' and c.relrowsecurity
   and c.relname not in ('platform_access_controls','platform_access_audit','platform_subscription_collections')
 loop
  execute format('create policy p0_suspension_gate on %I.%I as restrictive for all to authenticated using (public.p0_workspace_not_suspended(business_id)) with check (public.p0_workspace_not_suspended(business_id))',t.nspname,t.relname);
 end loop;
end $$;

-- Security-definer RPCs can bypass RLS. Guard tenant writes made in a client
-- context as well. Trusted billing processing can still update existing records.
create function public.p0_guard_suspended_write() returns trigger
language plpgsql security definer set search_path='' as $$
declare b uuid;
begin
 if tg_op='DELETE' then b:=old.business_id; else b:=new.business_id; end if;
 if (auth.role() in ('anon','authenticated') or (tg_table_name='bookings' and tg_op='INSERT'))
   and not public.p0_workspace_not_suspended(b) then
  raise exception 'Workspace access suspended' using errcode='42501'; end if;
 if tg_op='UPDATE' and auth.role() in ('anon','authenticated')
   and not public.p0_workspace_not_suspended(old.business_id) then
  raise exception 'Workspace access suspended' using errcode='42501'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end $$;
revoke all on function public.p0_guard_suspended_write() from public,anon,authenticated,service_role;
do $$
declare t record;
begin
 for t in select n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  join pg_attribute a on a.attrelid=c.oid and a.attname='business_id' and not a.attisdropped
  where n.nspname='public' and c.relkind='r' and c.relrowsecurity
   and c.relname not in ('platform_access_controls','platform_access_audit','platform_subscription_collections')
   and c.relname not like '%audit%' and c.relname not like '%denial%'
 loop
  execute format('create trigger p0_suspension_write_gate before insert or update or delete on %I.%I for each row execute function public.p0_guard_suspended_write()',t.nspname,t.relname);
 end loop;
end $$;
create policy p0_suspended_business_update on public.businesses as restrictive for update to authenticated
 using(public.p0_workspace_not_suspended(id)) with check(public.p0_workspace_not_suspended(id));
create policy p0_suspended_business_delete on public.businesses as restrictive for delete to authenticated
 using(public.p0_workspace_not_suspended(id));

create function public.platform_manage_access(
 p_business_id uuid,p_expected_version integer,p_action text,p_reason text,p_confirmation text,
 p_plan text default null,p_ends_at timestamptz default null,p_overrides jsonb default null
) returns integer language plpgsql security definer set search_path='' as $$
declare c public.platform_access_controls; old_state jsonb; k text; v jsonb; next_version integer;
begin
 if auth.uid() is null or public.platform_admin_entitlement_verified() is not true then
  raise exception 'Platform administrator required' using errcode='42501'; end if;
 if p_confirmation is distinct from 'CONFIRM' or length(btrim(coalesce(p_reason,''))) not between 5 and 1000 then
  raise exception 'Reason and confirmation required' using errcode='22023'; end if;
 -- Same business row lock used by subscription reconciliation.
 perform 1 from public.businesses where id=p_business_id and is_deleted=false for update;
 if not found then raise exception 'Business not found' using errcode='P0002'; end if;
 insert into public.platform_access_controls(business_id) values(p_business_id) on conflict do nothing;
 select * into c from public.platform_access_controls where business_id=p_business_id for update;
 if c.version is distinct from p_expected_version then raise exception 'Access changed; refresh' using errcode='40001'; end if;
 old_state:=to_jsonb(c);
 case p_action
 when 'grant' then
  if p_plan not in ('growth','scale') or p_plan is null or (p_ends_at is not null and p_ends_at<=now()) then
   raise exception 'Invalid grant' using errcode='22023'; end if;
  c.grant_plan:=p_plan;c.grant_starts_at:=now();c.grant_ends_at:=p_ends_at;
 when 'extend' then
  if c.grant_plan is null or p_ends_at is null or p_ends_at<=now()
    or (c.grant_ends_at is not null and p_ends_at<=c.grant_ends_at) then
   raise exception 'Invalid extension' using errcode='22023'; end if;
  c.grant_ends_at:=p_ends_at;
 when 'revoke' then c.grant_plan:=null;c.grant_starts_at:=null;c.grant_ends_at:=null;
 when 'suspend' then c.suspended:=true;
 when 'restore' then c.suspended:=false;
 when 'overrides' then
  if p_overrides is null or jsonb_typeof(p_overrides)<>'object' then raise exception 'Invalid overrides' using errcode='22023'; end if;
  for k,v in select * from jsonb_each(p_overrides) loop
   if not (k=any(public.p0_override_capabilities())) or jsonb_typeof(v)<>'boolean' then
    raise exception 'Unsupported capability override' using errcode='22023'; end if;
  end loop;
  c.capability_overrides:=p_overrides;
 else raise exception 'Unsupported action' using errcode='22023';
 end case;
 next_version:=c.version+1;
 update public.platform_access_controls set suspended=c.suspended,grant_plan=c.grant_plan,
  grant_starts_at=c.grant_starts_at,grant_ends_at=c.grant_ends_at,capability_overrides=c.capability_overrides,
  version=next_version,updated_at=now(),updated_by=auth.uid() where business_id=p_business_id returning * into c;
 insert into public.platform_access_audit(business_id,actor_id,reason,action,previous_state,new_state)
 values(p_business_id,auth.uid(),btrim(p_reason),p_action,old_state,to_jsonb(c));
 return next_version;
end $$;
revoke all on function public.platform_manage_access(uuid,integer,text,text,text,text,timestamptz,jsonb) from public,anon,service_role;
grant execute on function public.platform_manage_access(uuid,integer,text,text,text,text,timestamptz,jsonb) to authenticated;
-- Observed paid invoices are reporting evidence, not an entitlement or a charge.
create table public.platform_subscription_collections(
 stripe_invoice_id text primary key, business_id uuid not null references public.businesses(id) on delete restrict,
 amount_cents bigint not null check(amount_cents>0), currency text not null check(currency='usd'),
 paid_at timestamptz not null, observed_at timestamptz not null default now()
);
alter table public.platform_subscription_collections enable row level security;
revoke all on public.platform_subscription_collections from public,anon,authenticated,service_role;
grant select on public.platform_subscription_collections to service_role;
alter function public.reconcile_servonas_subscription(uuid,bigint,jsonb,text,uuid)
 rename to p0_reconcile_subscription_base;
revoke all on function public.p0_reconcile_subscription_base(uuid,bigint,jsonb,text,uuid) from public,anon,authenticated,service_role;
create function public.reconcile_servonas_subscription(
 p_business uuid,p_expected_version bigint,p_snapshot jsonb,p_event_id text default null,p_token uuid default null
) returns text language plpgsql security definer set search_path='' as $$
declare result text; invoice_id text; amount bigint; paid_time timestamptz; existing public.platform_subscription_collections;
begin
 result:=public.p0_reconcile_subscription_base(p_business,p_expected_version,p_snapshot,p_event_id,p_token);
 if coalesce((p_snapshot->>'paidVerified')::boolean,false) then
  invoice_id:=p_snapshot->>'paidInvoiceId'; amount:=(p_snapshot->>'paidAmountCents')::bigint;
  paid_time:=(p_snapshot->>'paidAt')::timestamptz;
  if invoice_id is not null and amount>0 and paid_time is not null and p_snapshot->>'paidCurrency'='usd' then
   insert into public.platform_subscription_collections(stripe_invoice_id,business_id,amount_cents,currency,paid_at)
   values(invoice_id,p_business,amount,'usd',paid_time) on conflict do nothing;
   select * into existing from public.platform_subscription_collections where stripe_invoice_id=invoice_id;
   if existing.business_id<>p_business or existing.amount_cents<>amount then
    raise exception 'Invoice ownership mismatch' using errcode='42501'; end if;
  end if;
 end if;
 return result;
end $$;
revoke all on function public.reconcile_servonas_subscription(uuid,bigint,jsonb,text,uuid) from public,anon,authenticated;
grant execute on function public.reconcile_servonas_subscription(uuid,bigint,jsonb,text,uuid) to service_role;
notify pgrst,'reload schema';
create function public.platform_admin_access_directory(
 p_query text default '',p_filter text default '',p_limit integer default 100,p_offset integer default 0,p_business uuid default null
) returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if public.platform_admin_entitlement_verified() is not true then raise exception 'Platform administrator required' using errcode='42501'; end if;
 return query
 select jsonb_build_object(
  'id',b.id,'name',b.name,'slug',b.slug,'createdAt',b.created_at,
  'owner',coalesce(nullif(concat_ws(' ',o.owner_first_name,o.owner_last_name),''),u.email,'Not set'),
  'email',coalesce(o.owner_email,u.email),'designation',o.customer_type,
  'access',public.platform_access_snapshot(b.id),'version',coalesce(c.version,0),
  'control',coalesce(to_jsonb(c),'{}'::jsonb),
  'purchasedPlan',s.plan_key,'subscriptionStatus',s.status,'trialEndsAt',s.trial_ends_at,
  'renewalAt',s.current_period_ends_at,'cancelAtPeriodEnd',s.cancel_at_period_end,
  'stripeCustomer',s.stripe_customer_id,'stripeSubscription',s.stripe_subscription_id,
  'contractedMonthlyCents',case when s.status='active' and s.stripe_subscription_id is not null
   then case s.plan_key when 'growth' then 5000 when 'scale' then 15000 end end,
  'observedCollectedCents',(select coalesce(sum(amount_cents),0) from public.platform_subscription_collections where business_id=b.id),
  'stripeConnectReady',coalesce(pay.charges_enabled and pay.payouts_enabled,false),
  'communicationsEnabled',coalesce(t.enabled,false),
  'communicationsReady',coalesce(ta.provisioning_status='active',false),
  'manualUsed',coalesce((select count(*) from public.manual_booking_usage_ledger l
   where l.business_id=b.id and l.state in ('reserved','consumed')
    and l.cycle_starts_at=(select cycle_starts_at from public.pricing_billing_cycle_bounds(
     coalesce(pr.billing_anchor_at,e.starts_at,b.created_at),now()))),0),
  'underlyingPlan',public.p0_base_entitlement_plan(b.id)
 )
 from public.businesses b
 left join public.platform_business_owner_setups o on o.business_id=b.id
 left join auth.users u on u.id=b.owner_user_id
 left join public.business_platform_subscriptions s on s.business_id=b.id
 left join public.platform_access_controls c on c.business_id=b.id
 left join public.business_pricing_profiles pr on pr.business_id=b.id
 left join public.business_payment_accounts pay on pay.business_id=b.id
 left join public.business_twilio_access t on t.business_id=b.id
 left join public.business_twilio_accounts ta on ta.business_id=b.id
 left join lateral (select starts_at from public.business_entitlements where business_id=b.id
  order by starts_at desc,created_at desc limit 1) e on true
 where b.is_deleted=false and (p_business is null or b.id=p_business)
 and (coalesce(p_query,'')='' or b.name ilike '%'||p_query||'%' or b.slug ilike '%'||p_query||'%'
  or coalesce(o.owner_email,u.email,'') ilike '%'||p_query||'%')
 and (coalesce(p_filter,'')='' or
  (p_filter in ('starter','growth','scale') and public.p0_effective_entitlement_plan(b.id)=p_filter) or
  (p_filter in ('trialing','active','past_due','canceled') and s.status=p_filter) or
  (p_filter='paid' and s.status='active' and s.stripe_subscription_id is not null) or
  (p_filter='complimentary' and c.grant_plan is not null and c.grant_starts_at<=now() and (c.grant_ends_at is null or c.grant_ends_at>now())) or
  (p_filter='suspended' and (coalesce(c.suspended,false) or public.p0_base_entitlement_plan(b.id) is null)) or
  (p_filter='legacy' and (o.customer_type='pilot' or pr.legacy_pricing_preserved)) or
  (p_filter='internal_test' and o.customer_type='internal_test'))
 order by b.created_at desc,b.id
 limit least(greatest(coalesce(p_limit,100),1),500) offset greatest(coalesce(p_offset,0),0);
end $$;
revoke all on function public.platform_admin_access_directory(text,text,integer,integer,uuid) from public,anon,service_role;
grant execute on function public.platform_admin_access_directory(text,text,integer,integer,uuid) to authenticated;

create function public.platform_admin_access_history(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if public.platform_admin_entitlement_verified() is not true then raise exception 'Platform administrator required' using errcode='42501'; end if;
 return jsonb_build_object(
  'administration',coalesce((select jsonb_agg(to_jsonb(x) order by x.occurred_at desc) from
    (select * from public.platform_access_audit where business_id=p_business_id order by occurred_at desc limit 100) x),'[]'::jsonb),
  'entitlements',coalesce((select jsonb_agg(to_jsonb(x) order by x.occurred_at desc) from
    (select event_type,entitlement_key,status,occurred_at from public.business_entitlement_audit_events
     where business_id=p_business_id order by occurred_at desc limit 100) x),'[]'::jsonb),
  'collections',coalesce((select jsonb_agg(to_jsonb(x) order by x.paid_at desc) from
    (select stripe_invoice_id,amount_cents,currency,paid_at from public.platform_subscription_collections
     where business_id=p_business_id order by paid_at desc limit 100) x),'[]'::jsonb));
end $$;
revoke all on function public.platform_admin_access_history(uuid) from public,anon,service_role;
grant execute on function public.platform_admin_access_history(uuid) to authenticated;
-- Retire direct legacy administrative mutation RPCs. Internal provisioning
-- triggers retain their owner execution context.
revoke all on function public.manage_business_entitlement(uuid,uuid,integer,text,text,timestamptz),
 public.grant_pilot_entitlement_admin(uuid,text),public.ensure_internal_test_entitlement(uuid,text)
 from public,anon,authenticated;
create function public.platform_change_trial_end(
 b uuid,e uuid,v integer,reason text,confirmation text,ends_at timestamptz
) returns void language plpgsql security definer set search_path='' as $$
declare before_state jsonb; after_state jsonb;
begin
 if auth.uid() is null or public.platform_admin_entitlement_verified() is not true
  or confirmation is distinct from 'CONFIRM' or length(btrim(coalesce(reason,''))) not between 5 and 1000
 then raise exception 'Authorized confirmation and reason required' using errcode='42501'; end if;
 perform 1 from public.businesses where id=b and is_deleted=false for update;
 if not found then raise exception 'Workspace unavailable'; end if;
 select to_jsonb(x) into before_state from public.business_entitlements x where x.id=e and x.business_id=b
  and (x.entitlement_key='pilot' or exists(select 1 from public.business_platform_subscriptions s where s.business_id=b and s.status='trialing'));
 if before_state is null or ends_at is null or ends_at<=now() then raise exception 'Active trial and future end required' using errcode='22023'; end if;
 perform public.manage_business_entitlement(b,e,v,'change_end_date',reason,ends_at);
 select to_jsonb(x) into after_state from public.business_entitlements x where x.id=e and x.business_id=b;
 insert into public.platform_access_audit(business_id,actor_id,reason,action,previous_state,new_state)
 values(b,auth.uid(),btrim(reason),'change_trial_end',before_state,after_state);
end $$;
revoke all on function public.platform_change_trial_end(uuid,uuid,integer,text,text,timestamptz) from public,anon,service_role;
grant execute on function public.platform_change_trial_end(uuid,uuid,integer,text,text,timestamptz) to authenticated;
create function public.platform_repair_internal_access(b uuid,reason text,confirmation text)
returns void language plpgsql security definer set search_path='' as $$
declare before_state jsonb; after_state jsonb;
begin
 if auth.uid() is null or public.platform_admin_entitlement_verified() is not true
  or confirmation is distinct from 'CONFIRM' or length(btrim(coalesce(reason,''))) not between 5 and 1000
 then raise exception 'Authorized confirmation and reason required' using errcode='42501'; end if;
 perform 1 from public.businesses where id=b and is_deleted=false for update;
 if not found then raise exception 'Workspace unavailable'; end if;
 select coalesce(jsonb_agg(to_jsonb(e)),'[]') into before_state from public.business_entitlements e where business_id=b;
 perform public.ensure_internal_test_entitlement(b,reason);
 select coalesce(jsonb_agg(to_jsonb(e)),'[]') into after_state from public.business_entitlements e where business_id=b;
 insert into public.platform_access_audit(business_id,actor_id,reason,action,previous_state,new_state)
 values(b,auth.uid(),btrim(reason),'repair_internal',before_state,after_state);
end $$;
revoke all on function public.platform_repair_internal_access(uuid,text,text) from public,anon,service_role;
grant execute on function public.platform_repair_internal_access(uuid,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
