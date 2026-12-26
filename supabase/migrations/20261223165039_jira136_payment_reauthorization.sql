begin;

create table public.booking_payment_authorizations (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 booking_id uuid not null,
 customer_id uuid not null,
 request_key text not null,
 status text not null check(status in ('requested','authorized','revoked','expired')),
 booking_revision timestamptz not null,
 total_cents bigint not null check(total_cents>0),
 paid_cents bigint not null check(paid_cents>=0),
 amount_cents bigint not null check(amount_cents>0),
 currency text not null check(currency='USD'),
 charge_at timestamptz not null,
 expires_at timestamptz not null,
 terms_version text not null check(terms_version='jira136_v1'),
 stripe_customer_id text not null,
 stripe_payment_method_id text,
 stripe_setup_intent_id text,
 actor_user_id uuid not null,
 authorized_at timestamptz,
 created_at timestamptz not null default now(),
 foreign key(business_id,booking_id) references public.bookings(business_id,id),
 unique(business_id,booking_id,request_key)
);
create unique index booking_one_payment_authorization on public.booking_payment_authorizations(business_id,booking_id)
 where status in ('requested','authorized');
alter table public.booking_payment_authorizations enable row level security;
revoke all on public.booking_payment_authorizations from public,anon,authenticated;
grant select,insert,update on public.booking_payment_authorizations to service_role;

create table public.booking_payment_request_deliveries (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null, booking_id uuid not null, request_key text not null,
 status text not null check(status in ('sending','sent','uncertain','unavailable')),
 channel text check(channel in ('sms','email')), created_at timestamptz not null default now(),
 foreign key(business_id,booking_id) references public.bookings(business_id,id),
 unique(business_id,booking_id,request_key)
);
create unique index booking_one_unresolved_payment_delivery on public.booking_payment_request_deliveries(business_id,booking_id)
 where status in ('sending','uncertain');
alter table public.booking_payment_request_deliveries enable row level security;
revoke all on public.booking_payment_request_deliveries from public,anon,authenticated;
grant select,insert,update on public.booking_payment_request_deliveries to service_role;

-- All writes use the same financial lock as checkout and amendments.
create function public.request_booking_payment_authorization(
 p_business uuid,p_booking uuid,p_actor uuid,p_key text,p_customer text,p_method text,p_token_hash text
) returns uuid language plpgsql security definer set search_path=public as $$
declare b public.bookings; a public.booking_payment_authorizations; result uuid; deadline timestamptz;
begin
 if auth.role() is distinct from 'service_role' or not exists(
  select 1 from public.business_members m join auth.users u on u.id=m.user_id
  where m.business_id=p_business and m.user_id=p_actor and m.role in ('owner','admin')
   and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 ) then raise exception 'Administrator required' using errcode='42501'; end if;
 if length(coalesce(p_key,'')) not between 8 and 160 or length(coalesce(p_token_hash,''))<>64
  or nullif(p_customer,'') is null then raise exception 'Invalid request' using errcode='22023'; end if;
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select * into strict b from public.bookings where business_id=p_business and id=p_booking for update;
 select * into a from public.booking_payment_authorizations where business_id=p_business and booking_id=p_booking and request_key=p_key;
 if found then return a.id; end if;
 if exists(select 1 from public.booking_payment_request_deliveries where business_id=p_business and booking_id=p_booking and status in ('sending','uncertain'))
 then raise exception 'Previous delivery requires review' using errcode='55000'; end if;
 deadline:=b.rental_ends_at;
 if b.status not in ('confirmed','paid') or b.customer_id is null or coalesce(b.balance_due_cents,0)<=0
  or b.balance_due_cents<>greatest(0,coalesce(b.total_cents,0)-coalesce(b.amount_paid_cents,0)+coalesce(b.refunded_cents,0))
  or b.payment_reconciliation_status='reconciliation_required' or deadline is null or deadline<=now()
  or b.stripe_customer_id is distinct from p_customer
  or coalesce(b.refunded_cents,0)<>0
  or coalesce(b.amount_paid_cents,0) is distinct from (select coalesce(sum(p.amount_cents),0) from public.payments p
   where p.business_id=p_business and (p.booking_id=p_booking or p.job_id=b.job_id) and p.status in ('succeeded','partially_refunded','refunded'))
  or exists(select 1 from public.p0_booking_checkout_claims where business_id=p_business and booking_id=p_booking and status='active')
  or exists(select 1 from public.rental_deposit_checkout_attempts where business_id=p_business and booking_id=p_booking and retired_at is null)
  or exists(select 1 from public.payments where business_id=p_business and (booking_id=p_booking or job_id=b.job_id) and status in ('pending','processing','requires_action'))
  or exists(select 1 from public.completed_job_payment_operations where business_id=p_business and job_id=b.job_id and status in ('ready','provider_pending','quarantined'))
 then raise exception 'Booking requires financial review' using errcode='55000'; end if;
 update public.booking_payment_authorizations set status='revoked' where business_id=p_business and booking_id=p_booking and status in ('requested','authorized');
 -- Requesting consent never enables collection. Previous evidence remains in history.
 update public.bookings set final_payment_authorized_at=null,final_payment_authorization_source=null,
  final_payment_authorization_version=null,balance_charge_scheduled_for=null
  where business_id=p_business and id=p_booking returning * into b;
 insert into public.booking_payment_authorizations(business_id,booking_id,customer_id,request_key,status,
  booking_revision,total_cents,paid_cents,amount_cents,currency,charge_at,expires_at,terms_version,
  stripe_customer_id,stripe_payment_method_id,actor_user_id)
 values(p_business,p_booking,b.customer_id,p_key,'requested',b.updated_at,b.total_cents,coalesce(b.amount_paid_cents,0),
  b.balance_due_cents,'USD',deadline,least(deadline,now()+interval '7 days'),'jira136_v1',p_customer,p_method,p_actor)
 returning id into result;
 insert into public.booking_manage_tokens(booking_id,business_id,token_hash,source,expires_at)
 values(p_booking,p_business,p_token_hash,'payment_request',least(deadline,now()+interval '7 days'));
 -- Reserve delivery under the same lock as the authorization request.
 insert into public.booking_payment_request_deliveries(business_id,booking_id,request_key,status)
 values(p_business,p_booking,p_key,'sending');
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,new_values)
 values(p_booking,p_business,'staff','payment_authorization_requested',jsonb_build_object('authorization_id',result,'actor_user_id',p_actor,'amount_cents',b.balance_due_cents,'charge_at',deadline));
 return result;
end $$;

create function public.confirm_booking_payment_authorization(
 p_business uuid,p_booking uuid,p_request uuid,p_customer text,p_method text,p_setup text,p_new_method boolean default false
) returns boolean language plpgsql security definer set search_path=public as $$
declare b public.bookings; a public.booking_payment_authorizations;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select * into strict b from public.bookings where business_id=p_business and id=p_booking for update;
 select * into strict a from public.booking_payment_authorizations where business_id=p_business and booking_id=p_booking and id=p_request for update;
 if a.status='authorized' and a.stripe_setup_intent_id=p_setup and a.stripe_payment_method_id=p_method then return true; end if;
 if a.status<>'requested' or a.expires_at<=now() or a.charge_at<=now() or b.updated_at is distinct from a.booking_revision
  or b.customer_id is distinct from a.customer_id or b.total_cents is distinct from a.total_cents
  or coalesce(b.amount_paid_cents,0)<>a.paid_cents or b.balance_due_cents<>a.amount_cents
  or b.stripe_customer_id is distinct from p_customer
  or coalesce(b.refunded_cents,0)<>0
  or coalesce(b.amount_paid_cents,0) is distinct from (select coalesce(sum(p.amount_cents),0) from public.payments p
   where p.business_id=p_business and (p.booking_id=p_booking or p.job_id=b.job_id) and p.status in ('succeeded','partially_refunded','refunded')) or p_customer is distinct from a.stripe_customer_id
  or nullif(p_method,'') is null or nullif(p_setup,'') is null
  or (not coalesce(p_new_method,false) and a.stripe_payment_method_id is not null and a.stripe_payment_method_id is distinct from p_method)
  or b.status not in ('confirmed','paid') or b.payment_reconciliation_status='reconciliation_required'
  or exists(select 1 from public.p0_booking_checkout_claims where business_id=p_business and booking_id=p_booking and status='active')
  or exists(select 1 from public.payments where business_id=p_business and (booking_id=p_booking or job_id=b.job_id) and status in ('pending','processing','requires_action'))
  or exists(select 1 from public.rental_deposit_checkout_attempts where business_id=p_business and booking_id=p_booking and retired_at is null)
  or exists(select 1 from public.completed_job_payment_operations where business_id=p_business and job_id=b.job_id and status in ('ready','provider_pending','quarantined'))
 then raise exception 'Authorization expired or booking changed' using errcode='40001'; end if;
 update public.bookings set stripe_payment_method_id=p_method,final_payment_authorized_at=now(),
  final_payment_authorization_source='customer_manage_booking',final_payment_authorization_version='jira136_reauth_v1',
  balance_charge_scheduled_for=a.charge_at where business_id=p_business and id=p_booking returning * into b;
 update public.booking_payment_authorizations set status='authorized',authorized_at=now(),
  stripe_payment_method_id=p_method,stripe_setup_intent_id=p_setup,booking_revision=b.updated_at where id=a.id;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,new_values)
 values(p_booking,p_business,'customer','payment_authorization_accepted',jsonb_build_object('authorization_id',a.id,
  'amount_cents',a.amount_cents,'currency',a.currency,'charge_at',a.charge_at,'terms_version',a.terms_version));
 return true;
end $$;

create function public.defer_booking_payment_authorization(p_business uuid,p_booking uuid,p_actor uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role() is distinct from 'service_role' or not exists(
  select 1 from public.business_members m join auth.users u on u.id=m.user_id
  where m.business_id=p_business and m.user_id=p_actor and m.role in ('owner','admin')
   and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 ) then raise exception 'Administrator required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business,p_booking);
 if exists(select 1 from public.payments p join public.bookings b on b.id=p_booking and b.business_id=p_business
  where p.business_id=p_business and (p.booking_id=b.id or p.job_id=b.job_id) and p.status in ('pending','processing','requires_action'))
  or exists(select 1 from public.p0_booking_checkout_claims where business_id=p_business and booking_id=p_booking and status='active')
 then raise exception 'Payment requires review' using errcode='55000'; end if;
 update public.booking_payment_authorizations set status='revoked'
  where business_id=p_business and booking_id=p_booking and status in ('requested','authorized');
 update public.bookings set final_payment_authorized_at=null,final_payment_authorization_source=null,
  final_payment_authorization_version=null,balance_charge_scheduled_for=null
  where business_id=p_business and id=p_booking;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,new_values)
  values(p_booking,p_business,'staff','payment_collection_deferred',jsonb_build_object('actor_user_id',p_actor));
end $$;
revoke all on function public.defer_booking_payment_authorization(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.defer_booking_payment_authorization(uuid,uuid,uuid) to service_role;

-- Production has a booking timestamp trigger. Ensure an authorization revision
-- also advances monotonically within a transaction and in schema replays.
create function public.touch_jira136_booking_revision() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if exists(select 1 from public.booking_payment_authorizations a where a.business_id=old.business_id and a.booking_id=old.id) then
  new.updated_at:=greatest(clock_timestamp(),old.updated_at+interval '1 microsecond');
 end if;
 return new;
end $$;
create trigger zz_jira136_booking_revision before update on public.bookings
 for each row execute function public.touch_jira136_booking_revision();
revoke all on function public.touch_jira136_booking_revision() from public,anon,authenticated;

-- Job completion normally changes only the booking status and revision. Carry
-- consent across that exact transition; every other booking change stays stale.
create function public.advance_jira136_authorization_on_completion() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if old.status in ('confirmed','paid') and new.status='completed'
  and (to_jsonb(new)-array['status','updated_at','updated_by'])=(to_jsonb(old)-array['status','updated_at','updated_by'])
  and exists(select 1 from public.jobs j where j.business_id=new.business_id and j.id=new.job_id and j.status='completed' and not j.is_deleted)
 then
  update public.booking_payment_authorizations set booking_revision=new.updated_at
   where business_id=new.business_id and booking_id=new.id and status='authorized' and booking_revision=old.updated_at;
 end if;
 return new;
end $$;
create trigger jira136_advance_authorization_on_completion after update on public.bookings
 for each row execute function public.advance_jira136_authorization_on_completion();
revoke all on function public.advance_jira136_authorization_on_completion() from public,anon,authenticated;

-- The canonical payment claim inserts its operation in the same transaction
-- as the ledger attempt. Reject a stale or early claim before it can commit.
create function public.guard_jira136_authorized_collection() returns trigger
language plpgsql security definer set search_path=public as $$
declare b public.bookings; a public.booking_payment_authorizations;
begin
 if tg_op='UPDATE' and (new.status is not distinct from old.status or new.status<>'provider_pending') then return new; end if;
 select * into b from public.bookings where business_id=new.business_id and job_id=new.job_id order by created_at desc limit 1;
 if not found then return new; end if;
 if b.final_payment_authorization_version is distinct from 'jira136_reauth_v1' then
  if exists(select 1 from public.booking_payment_authorizations where business_id=b.business_id and booking_id=b.id) then
   raise exception 'Renewed payment authorization is required' using errcode='55000';
  end if;
  return new;
 end if;
 perform public.lock_booking_financial_operations(b.business_id,b.id);
 select * into b from public.bookings where business_id=b.business_id and id=b.id for update;
 select * into a from public.booking_payment_authorizations where business_id=b.business_id and booking_id=b.id and status='authorized' for update;
 if not found or a.booking_revision is distinct from b.updated_at or a.amount_cents is distinct from b.balance_due_cents::bigint
  or a.total_cents is distinct from b.total_cents::bigint or a.paid_cents is distinct from coalesce(b.amount_paid_cents,0)::bigint
  or a.stripe_payment_method_id is distinct from b.stripe_payment_method_id
  or a.stripe_customer_id is distinct from b.stripe_customer_id
  or a.charge_at is distinct from b.balance_charge_scheduled_for or a.charge_at>now()
  or not exists(select 1 from public.jobs j where j.business_id=b.business_id and j.id=b.job_id and j.status='completed')
  or not exists(select 1 from public.payments p where p.id=new.payment_id and p.business_id=b.business_id
   and p.job_id=b.job_id and p.customer_id=b.customer_id and p.amount_cents=a.amount_cents
   and p.invoice_id=new.invoice_id and p.provider_account_id=new.provider_account_id)
  or not exists(select 1 from public.business_payment_accounts p where p.business_id=b.business_id
   and p.provider='stripe' and p.charges_enabled and p.provider_account_id=new.provider_account_id)
 then raise exception 'Renewed payment authorization requires review' using errcode='55000'; end if;
 return new;
end $$;
create trigger jira136_guard_authorized_collection before insert or update of status on public.completed_job_payment_operations
 for each row execute function public.guard_jira136_authorized_collection();
revoke all on function public.request_booking_payment_authorization(uuid,uuid,uuid,text,text,text,text),
 public.confirm_booking_payment_authorization(uuid,uuid,uuid,text,text,text,boolean),public.guard_jira136_authorized_collection() from public,anon,authenticated;
grant execute on function public.request_booking_payment_authorization(uuid,uuid,uuid,text,text,text,text),
 public.confirm_booking_payment_authorization(uuid,uuid,uuid,text,text,text,boolean) to service_role;
notify pgrst,'reload schema';
commit;
