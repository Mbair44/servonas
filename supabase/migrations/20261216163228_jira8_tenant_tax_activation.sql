-- Forward-only tenant activation. No provider calls, backfill or activation.
begin;
create table public.tax_lifecycle_global_control (
 singleton boolean primary key default true check(singleton),
 paused boolean not null default true
);
insert into public.tax_lifecycle_global_control(singleton,paused) values(true,true);
create table public.tax_lifecycle_tenant_controls (
 business_id uuid primary key references public.businesses(id) on delete restrict,
 activation_id uuid not null unique,
 start_at timestamptz not null,
 connected_account_id text not null check(connected_account_id ~ '^acct_[A-Za-z0-9]+$'),
 enabled boolean not null default false,
 updated_at timestamptz not null default now()
);
create table public.tax_lifecycle_control_audit (
 id uuid primary key default gen_random_uuid(),
 business_id uuid references public.businesses(id) on delete restrict,
 actor_id uuid not null,
 action text not null,
 reason text not null check(length(trim(reason)) between 5 and 500),
 before_state jsonb,
 after_state jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.tax_lifecycle_global_control enable row level security;
alter table public.tax_lifecycle_tenant_controls enable row level security;
alter table public.tax_lifecycle_control_audit enable row level security;
revoke all on public.tax_lifecycle_global_control,public.tax_lifecycle_tenant_controls,public.tax_lifecycle_control_audit from public,anon,authenticated,service_role;
grant select on public.tax_lifecycle_global_control,public.tax_lifecycle_tenant_controls,public.tax_lifecycle_control_audit to authenticated,service_role;
create policy platform_read on public.tax_lifecycle_global_control for select to authenticated using(public.is_servonas_platform_admin());
create policy platform_read on public.tax_lifecycle_tenant_controls for select to authenticated using(public.is_servonas_platform_admin());
create policy platform_read on public.tax_lifecycle_control_audit for select to authenticated using(public.is_servonas_platform_admin());

create function public.admin_set_tax_lifecycle_tenant(p_business_id uuid,p_action text,p_start_at timestamptz,p_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare old_row public.tax_lifecycle_tenant_controls; new_row public.tax_lifecycle_tenant_controls; acct text;
begin
 if auth.uid() is null or not coalesce(public.is_servonas_platform_admin(),false) then raise exception 'Platform administration required' using errcode='42501'; end if;
 if p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'Administrative reason required'; end if;
 perform 1 from public.businesses where id=p_business_id for update;
 if not found then raise exception 'Business not found'; end if;
 select * into old_row from public.tax_lifecycle_tenant_controls where business_id=p_business_id for update;
 if p_action='activate' then
  if old_row.business_id is not null then raise exception 'Existing activation must be resumed'; end if;
  if p_start_at is null or p_start_at < clock_timestamp() then raise exception 'Activation must be scheduled in the future'; end if;
 elsif p_action='pause' then
  if old_row.business_id is null or not old_row.enabled then raise exception 'Tenant is not enabled'; end if;
 elsif p_action='resume' then
  if old_row.business_id is null or old_row.enabled then raise exception 'Tenant is not paused'; end if;
 else raise exception 'Invalid action'; end if;
 if p_action in ('activate','resume') then
  select provider_account_id into acct from public.business_payment_accounts
   where business_id=p_business_id and provider='stripe' and charges_enabled and onboarding_status='complete';
  if acct is null or acct !~ '^acct_[A-Za-z0-9]+$' then raise exception 'Ready connected Stripe account required'; end if;
  if p_action='resume' and acct is distinct from old_row.connected_account_id then raise exception 'Connected account changed; review required'; end if;
 end if;
 if p_action='activate' then
  insert into public.tax_lifecycle_tenant_controls(business_id,activation_id,start_at,connected_account_id,enabled)
   values(p_business_id,gen_random_uuid(),p_start_at,acct,true) returning * into new_row;
 else
  update public.tax_lifecycle_tenant_controls set enabled=(p_action='resume'),updated_at=now()
   where business_id=p_business_id returning * into new_row;
 end if;
 insert into public.tax_lifecycle_control_audit(business_id,actor_id,action,reason,before_state,after_state)
 values(p_business_id,auth.uid(),p_action,trim(p_reason),case when old_row.business_id is null then null else to_jsonb(old_row) end,to_jsonb(new_row));
end $$;
create function public.admin_set_tax_lifecycle_global_pause(p_paused boolean,p_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare prior boolean;
begin
 if auth.uid() is null or not coalesce(public.is_servonas_platform_admin(),false) then raise exception 'Platform administration required' using errcode='42501'; end if;
 if p_paused is null or p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'Pause state and reason required'; end if;
 select paused into prior from public.tax_lifecycle_global_control where singleton for update;
 update public.tax_lifecycle_global_control set paused=p_paused where singleton;
 insert into public.tax_lifecycle_control_audit(actor_id,action,reason,before_state,after_state)
 values(auth.uid(),case when p_paused then 'global_pause' else 'global_resume' end,trim(p_reason),jsonb_build_object('paused',prior),jsonb_build_object('paused',p_paused));
end $$;

-- An activation ID and current account must agree at every boundary.
create function public.forward_tax_tenant_eligibility(p_business_id uuid)
returns jsonb language sql stable security definer set search_path=public as $$
 select jsonb_build_object('businessId',c.business_id,'activationId',c.activation_id,'startAt',c.start_at,'connectedAccountId',c.connected_account_id)
 from public.tax_lifecycle_tenant_controls c
 join public.tax_lifecycle_global_control g on g.singleton and not g.paused
 join public.business_payment_accounts a on a.business_id=c.business_id and a.provider='stripe'
  and a.provider_account_id=c.connected_account_id and a.charges_enabled and a.onboarding_status='complete'
 where c.business_id=p_business_id and c.enabled and c.start_at<=now()
$$;
create function public.forward_tax_evidence_eligible(p_business_id uuid,p_booking_id uuid,p_account text,p_evidence jsonb)
returns boolean language sql stable security definer set search_path=public as $$
 select coalesce(exists(
  select 1 from public.bookings b
  join public.tax_lifecycle_tenant_controls c on c.business_id=b.business_id
  join public.tax_lifecycle_global_control g on g.singleton and not g.paused
  join public.business_payment_accounts a on a.business_id=c.business_id and a.provider='stripe' and a.provider_account_id=c.connected_account_id and a.charges_enabled and a.onboarding_status='complete'
  where b.id=p_booking_id and b.business_id=p_business_id and c.enabled and c.start_at<=now()
   and b.created_at>=c.start_at and c.connected_account_id=p_account
   and p_evidence->>'businessId'=c.business_id::text and p_evidence->>'activationId'=c.activation_id::text
   and p_evidence->>'connectedAccountId'=c.connected_account_id
   and p_evidence->>'recognition'='final_payment' and p_evidence->>'version'='1'
   and (p_evidence->>'startAt')::timestamptz=c.start_at
 ),false)
$$;
-- Do not mutate or delete prior evidence/jobs. Reject new unscoped inserts.
create function public.guard_forward_tax_job_insert() returns trigger
language plpgsql security definer set search_path=public as $$
declare root public.stripe_tax_lifecycle_jobs; parent public.stripe_tax_lifecycle_jobs; evidence jsonb;
begin
 if new.kind='booking' then
  select tax_snapshot->'taxLifecycle' into evidence from public.bookings where id=new.booking_id and business_id=new.business_id;
  if evidence is distinct from (new.payload-'recognizedAt') then return null; end if;
 else
  select * into root from public.stripe_tax_lifecycle_jobs where id=new.original_job_id
   and business_id=new.business_id and booking_id=new.booking_id and kind in ('booking','amendment')
   and connected_account_id=new.connected_account_id;
  if not found then return null; end if;
  if root.kind='amendment' then
   if new.kind<>'refund' then return null; end if;
   select * into parent from public.stripe_tax_lifecycle_jobs where id=root.original_job_id and business_id=new.business_id
    and booking_id=new.booking_id and connected_account_id=new.connected_account_id and kind='booking';
   if not found then return null; end if;
   evidence:=parent.payload;
  else evidence:=root.payload; end if;
  if new.kind='amendment' and new.status<>'review' and (new.payload->>'activationId' is distinct from evidence->>'activationId'
   or new.payload->>'businessId' is distinct from evidence->>'businessId') then return null; end if;
 end if;
 if not public.forward_tax_evidence_eligible(new.business_id,new.booking_id,new.connected_account_id,evidence) then return null; end if;
 return new;
end $$;
create trigger guard_forward_tax_job_insert before insert on public.stripe_tax_lifecycle_jobs
 for each row execute function public.guard_forward_tax_job_insert();

create function public.forward_tax_job_eligible(p_id uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select coalesce((select public.forward_tax_evidence_eligible(j.business_id,j.booking_id,j.connected_account_id,
  case when j.kind='booking' then j.payload when root.kind='booking' then root.payload else base.payload end)
 from public.stripe_tax_lifecycle_jobs j
 left join public.stripe_tax_lifecycle_jobs root on root.id=j.original_job_id and root.business_id=j.business_id
  and root.booking_id=j.booking_id and root.connected_account_id=j.connected_account_id and root.kind in ('booking','amendment')
 left join public.stripe_tax_lifecycle_jobs base on base.id=root.original_job_id and base.business_id=j.business_id
  and base.booking_id=j.booking_id and base.connected_account_id=j.connected_account_id and base.kind='booking'
 where j.id=p_id and (j.kind='booking' or root.kind='booking' or (j.kind='refund' and root.kind='amendment' and base.id is not null))),false)
$$;
create function public.authorize_forward_tax_job(p_job_id uuid,p_lease uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.stripe_tax_lifecycle_jobs where id=p_job_id and status='processing'
  and lease_token=p_lease and lease_until>now() and public.forward_tax_job_eligible(id))
$$;
create or replace function public.claim_forward_tax_job() returns setof public.stripe_tax_lifecycle_jobs
language plpgsql security definer set search_path=public as $$
declare j public.stripe_tax_lifecycle_jobs;
begin
 select * into j from public.stripe_tax_lifecycle_jobs x
 where ((status in ('pending','retry') and next_attempt_at<=now()) or (status='processing' and lease_until<=now()))
  and public.forward_tax_job_eligible(x.id)
 order by created_at for update skip locked limit 1;
 if not found then return; end if;
 if j.first_attempt_at is not null and j.first_attempt_at<now()-interval '23 hours' then
  update public.stripe_tax_lifecycle_jobs set status='review',last_error='Idempotency window elapsed; reconcile with Stripe before retry',updated_at=now() where id=j.id;
  return;
 end if;
 update public.stripe_tax_lifecycle_jobs set status='processing',attempts=attempts+1,
  first_attempt_at=coalesce(first_attempt_at,now()),lease_token=gen_random_uuid(),lease_until=now()+interval '5 minutes',updated_at=now()
 where id=j.id returning * into j;
 return next j;
end $$;
-- Keep paused refund allocations in review. In-flight provider outcomes may
-- still be recorded by finish_forward_tax_job after a pause.
create function public.guard_forward_tax_refund_allocation() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if old.kind='refund' and old.status='review' and new.status='pending'
    and not public.forward_tax_job_eligible(old.id) then
  raise exception 'Tax lifecycle is paused or ineligible';
 end if;
 return new;
end $$;
create trigger guard_forward_tax_refund_allocation before update on public.stripe_tax_lifecycle_jobs
 for each row execute function public.guard_forward_tax_refund_allocation();
create or replace function public.ready_reviewed_refund_tax(p_limit integer)
returns table(business_id uuid,refund_id uuid)
language plpgsql security definer set search_path=public as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 return query select r.business_id,r.refund_id from public.refund_review_requests r
 join public.payment_refunds f on f.business_id=r.business_id and f.id=r.refund_id and f.status='succeeded'
 join public.stripe_tax_lifecycle_jobs j on j.business_id=r.business_id and j.source_id=r.refund_id and j.kind='refund'
 join public.stripe_tax_lifecycle_jobs o on o.id=r.original_tax_job_id and o.business_id=r.business_id and o.status='posted'
 where r.status='approved' and j.status='review' and j.last_error='Tax allocation required'
  and public.forward_tax_job_eligible(j.id)
 order by r.created_at limit greatest(1,least(coalesce(p_limit,50),100));
end $$;
revoke all on function public.guard_forward_tax_refund_allocation(),public.ready_reviewed_refund_tax(integer) from public,anon,authenticated;
grant execute on function public.ready_reviewed_refund_tax(integer) to service_role;
-- Explicit recovery for marked forward bookings paid while processing was paused.
-- Never creates evidence or includes unmarked or pre-activation bookings.
create function public.admin_recheck_forward_tax_booking(p_business_id uuid,p_booking_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare e jsonb;
begin
 if auth.uid() is null or not coalesce(public.is_servonas_platform_admin(),false) then raise exception 'Platform administration required' using errcode='42501'; end if;
 if p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'Administrative reason required'; end if;
 select tax_snapshot->'taxLifecycle' into e from public.bookings
  where id=p_booking_id and business_id=p_business_id for update;
 if not found or not public.forward_tax_evidence_eligible(p_business_id,p_booking_id,e->>'connectedAccountId',e)
  then raise exception 'Booking is not eligible for forward tax recovery'; end if;
 if not public.forward_tax_booking_fully_paid(p_business_id,p_booking_id) then raise exception 'Booking is not fully paid'; end if;
 perform public.enqueue_final_booking_tax(p_business_id,p_booking_id);
 perform public.enqueue_final_amendment_tax(p_business_id,p_booking_id);
 insert into public.tax_lifecycle_control_audit(business_id,actor_id,action,reason,after_state)
 values(p_business_id,auth.uid(),'recheck_booking',trim(p_reason),jsonb_build_object('bookingId',p_booking_id));
end $$;
revoke all on function public.admin_recheck_forward_tax_booking(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.admin_recheck_forward_tax_booking(uuid,uuid,text) to authenticated;
revoke all on function public.admin_set_tax_lifecycle_tenant(uuid,text,timestamptz,text),
 public.admin_set_tax_lifecycle_global_pause(boolean,text),public.forward_tax_tenant_eligibility(uuid),
 public.forward_tax_evidence_eligible(uuid,uuid,text,jsonb),public.guard_forward_tax_job_insert(),
 public.forward_tax_job_eligible(uuid),public.authorize_forward_tax_job(uuid,uuid),public.claim_forward_tax_job()
 from public,anon,authenticated;
grant execute on function public.admin_set_tax_lifecycle_tenant(uuid,text,timestamptz,text),
 public.admin_set_tax_lifecycle_global_pause(boolean,text) to authenticated;
grant execute on function public.forward_tax_tenant_eligibility(uuid),public.forward_tax_job_eligible(uuid),
 public.authorize_forward_tax_job(uuid,uuid),public.claim_forward_tax_job() to service_role;
commit;
