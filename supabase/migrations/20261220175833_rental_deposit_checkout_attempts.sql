-- Preserve the shared financial claim guard while allowing an unpaid deposit
-- to exceed the remaining post-deposit balance.
create or replace function public.claim_p0_booking_checkout(p_business uuid,p_booking uuid,p_amount bigint,p_request text)
returns uuid language plpgsql security definer set search_path=public as $$
declare b public.bookings; c public.p0_booking_checkout_claims; result uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select * into b from public.bookings where business_id=p_business and id=p_booking for update;
 if p_amount is null or p_amount<=0 or nullif(p_request,'') is null or (p_amount>coalesce(b.balance_due_cents,0) and not (b.status='pending_payment' and p_amount=coalesce(b.deposit_cents,0)-coalesce(b.amount_paid_cents,0)))
  or b.payment_reconciliation_status='reconciliation_required' then raise exception 'Balance unavailable' using errcode='55000'; end if;
 select * into c from public.p0_booking_checkout_claims where business_id=p_business and booking_id=p_booking and status='active' for update;
 if found then
  if c.request_key=p_request and c.amount_cents=p_amount then return c.id; end if;
  raise exception 'Checkout already active' using errcode='55000';
 end if;
 if exists(select 1 from public.payments p where p.business_id=p_business and
  (p.booking_id=p_booking or (b.job_id is not null and p.job_id=b.job_id))
  and p.status in ('pending','processing','requires_action')) then raise exception 'Payment pending' using errcode='55000'; end if;
 insert into public.p0_booking_checkout_claims(business_id,booking_id,amount_cents,request_key)
 values(p_business,p_booking,p_amount,p_request) returning id into result;
 return result;
end $$;

-- Service-only coordination for assisted deposit Checkout Sessions.
create table public.rental_deposit_checkout_attempts (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 booking_id uuid not null references public.bookings(id),
 account_id text not null,
 amount_cents bigint not null check(amount_cents > 0),
 session_id text,
 create_params jsonb,
 fee_reservation_id uuid,
 checkout_claim_id uuid references public.p0_booking_checkout_claims(id),
 created_at timestamptz not null default now(),
 retired_at timestamptz
);
create unique index rental_deposit_one_active_attempt on public.rental_deposit_checkout_attempts(booking_id) where retired_at is null;
create unique index rental_deposit_session_identity on public.rental_deposit_checkout_attempts(session_id) where session_id is not null;
alter table public.rental_deposit_checkout_attempts enable row level security;
revoke all on public.rental_deposit_checkout_attempts from public, anon, authenticated;
grant select,insert,update on public.rental_deposit_checkout_attempts to service_role;

-- Durable revocation requests also cover sessions created before this migration.
create table public.rental_deposit_session_revocations (
 business_id uuid not null references public.businesses(id),
 booking_id uuid not null references public.bookings(id),
 session_id text not null,
 account_id text,
 created_at timestamptz not null default now(),
 resolved_at timestamptz,
 outcome text,
 attempt_count integer not null default 0,
 next_attempt_at timestamptz not null default now(),
 last_error text,
 lease_token uuid,
 lease_until timestamptz,
 primary key(business_id,booking_id,session_id)
);
alter table public.rental_deposit_session_revocations enable row level security;
revoke all on public.rental_deposit_session_revocations from public,anon,authenticated;
grant select,insert,update on public.rental_deposit_session_revocations to service_role;

create index rental_deposit_revocations_due on public.rental_deposit_session_revocations(next_attempt_at,created_at) where resolved_at is null;

-- Lease bounded batches. Expired leases are recoverable after a worker crash.
create function public.claim_rental_deposit_revocations(p_business uuid default null,p_booking uuid default null,p_limit integer default 20)
returns setof public.rental_deposit_session_revocations language sql security invoker set search_path=public as $$
 with due as (
  select business_id,booking_id,session_id from public.rental_deposit_session_revocations
  where resolved_at is null and next_attempt_at<=now() and (lease_until is null or lease_until<=now())
   and (p_business is null or business_id=p_business) and (p_booking is null or booking_id=p_booking)
  order by next_attempt_at,created_at
  limit greatest(1,least(coalesce(p_limit,20),50)) for update skip locked
 )
 update public.rental_deposit_session_revocations r
 set lease_token=gen_random_uuid(),lease_until=now()+interval '10 minutes',attempt_count=r.attempt_count+1
 from due where r.business_id=due.business_id and r.booking_id=due.booking_id and r.session_id=due.session_id
 returning r.*;
$$;
revoke all on function public.claim_rental_deposit_revocations(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.claim_rental_deposit_revocations(uuid,uuid,integer) to service_role;

create function public.queue_reconciled_rental_deposit_session() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.payment_reconciliation_status='reconciliation_required'
    and (old.payment_reconciliation_status is distinct from new.payment_reconciliation_status
      or old.stripe_checkout_session_id is distinct from new.stripe_checkout_session_id)
    and new.stripe_checkout_session_id is not null then
  insert into public.rental_deposit_session_revocations(business_id,booking_id,session_id,account_id)
  values(new.business_id,new.id,new.stripe_checkout_session_id,
   (select account_id from public.rental_deposit_checkout_attempts where business_id=new.business_id and booking_id=new.id and session_id=new.stripe_checkout_session_id limit 1))
  on conflict do nothing;
 end if;
 return new;
end $$;
-- Include pre-migration links already awaiting reconciliation.
insert into public.rental_deposit_session_revocations(business_id,booking_id,session_id)
select business_id,id,stripe_checkout_session_id from public.bookings
where status='pending_payment' and payment_reconciliation_status='reconciliation_required'
 and stripe_checkout_session_id is not null
on conflict do nothing;
revoke all on function public.queue_reconciled_rental_deposit_session() from public,anon,authenticated;
create trigger rental_deposit_reconciliation_revocation
after update of payment_reconciliation_status,stripe_checkout_session_id on public.bookings
for each row execute function public.queue_reconciled_rental_deposit_session();

create function public.claim_rental_deposit_attempt(p_business uuid,p_booking uuid,p_account text,p_amount bigint)
returns public.rental_deposit_checkout_attempts language plpgsql security invoker set search_path=public as $$
declare b public.bookings; a public.rental_deposit_checkout_attempts; c public.p0_booking_checkout_claims; claim_id uuid;
begin
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select * into b from public.bookings where id=p_booking and business_id=p_business for update;
 if not found or b.status<>'pending_payment' or coalesce(b.deposit_cents,0)-coalesce(b.amount_paid_cents,0)<>p_amount or p_amount<=0 then
  raise exception 'Deposit is paid or booking changed';
 end if;
 if b.payment_reconciliation_status='reconciliation_required' then raise exception 'Deposit requires reconciliation' using errcode='55000'; end if;
 select * into a from public.rental_deposit_checkout_attempts where booking_id=p_booking and business_id=p_business and retired_at is null;
 if found then
  if a.account_id<>p_account or a.amount_cents<>p_amount then raise exception 'Deposit attempt needs reconciliation'; end if;
  select * into c from public.p0_booking_checkout_claims where id=a.checkout_claim_id and business_id=p_business and booking_id=p_booking and status='active';
  if not found then raise exception 'Deposit requires reconciliation' using errcode='55000'; end if;
  perform public.claim_p0_booking_checkout(p_business,p_booking,p_amount,c.request_key);
  return a;
 end if;
 select * into c from public.p0_booking_checkout_claims where business_id=p_business and booking_id=p_booking and status='active' for update;
 if found then
  if c.session_id is null or c.session_id is distinct from b.stripe_checkout_session_id or c.amount_cents<>p_amount then
   raise exception 'Another checkout requires reconciliation' using errcode='55000';
  end if;
  claim_id:=public.claim_p0_booking_checkout(p_business,p_booking,p_amount,c.request_key);
 end if;
 insert into public.rental_deposit_checkout_attempts(business_id,booking_id,account_id,amount_cents,session_id)
 values(p_business,p_booking,p_account,p_amount,b.stripe_checkout_session_id) returning * into a;
 if claim_id is null then
  claim_id:=public.claim_p0_booking_checkout(p_business,p_booking,p_amount,'rental-deposit:'||a.id);
  if a.session_id is not null then
   update public.p0_booking_checkout_claims set session_id=a.session_id,updated_at=now() where id=claim_id and business_id=p_business and status='active';
  end if;
 end if;
 update public.rental_deposit_checkout_attempts set checkout_claim_id=claim_id where id=a.id returning * into a;
 return a;
end $$;

create function public.finish_rental_deposit_attempt(p_business uuid,p_booking uuid,p_attempt uuid,p_session text,p_deadline timestamptz,p_never boolean,p_update_deadline boolean)
returns boolean language plpgsql security invoker set search_path=public as $$
declare b public.bookings; a public.rental_deposit_checkout_attempts; c public.p0_booking_checkout_claims;
begin
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select * into b from public.bookings where id=p_booking and business_id=p_business for update;
 select * into a from public.rental_deposit_checkout_attempts where id=p_attempt and booking_id=p_booking and business_id=p_business and retired_at is null for update;
 if not found or b.status<>'pending_payment' or coalesce(b.deposit_cents,0)-coalesce(b.amount_paid_cents,0)<>a.amount_cents
  or (a.session_id is not null and a.session_id<>p_session) then return false; end if;
 select * into c from public.p0_booking_checkout_claims where id=a.checkout_claim_id and business_id=p_business and booking_id=p_booking and status='active' for update;
 if not found or (c.session_id is not null and c.session_id<>p_session) then return false; end if;
 if b.payment_reconciliation_status='reconciliation_required' then
  -- Retain the Stripe identity for webhook reconciliation even when returning a link is forbidden.
  update public.p0_booking_checkout_claims set session_id=p_session,updated_at=now() where id=c.id;
  update public.rental_deposit_checkout_attempts set session_id=p_session where id=a.id;
  update public.bookings set stripe_checkout_session_id=p_session where id=p_booking and business_id=p_business
   and (stripe_checkout_session_id is null or stripe_checkout_session_id=p_session);
  insert into public.rental_deposit_session_revocations(business_id,booking_id,session_id,account_id)
  values(p_business,p_booking,p_session,a.account_id) on conflict do nothing;
  return false;
 end if;
 perform public.claim_p0_booking_checkout(p_business,p_booking,a.amount_cents,c.request_key);
 update public.p0_booking_checkout_claims set session_id=p_session,updated_at=now()
  where id=a.checkout_claim_id and business_id=p_business and booking_id=p_booking and status='active'
   and (session_id is null or session_id=p_session);
 if not found then return false; end if;
 update public.rental_deposit_checkout_attempts set session_id=p_session where id=a.id;
 update public.bookings set stripe_checkout_session_id=p_session,payment_request_expires_at=case when p_update_deadline then p_deadline else payment_request_expires_at end,payment_request_never_expires=case when p_update_deadline then p_never else payment_request_never_expires end where id=p_booking and business_id=p_business;
 return true;
end $$;

-- Called only after Stripe confirms the session is expired and unpaid.
create function public.retire_rental_deposit_attempt(p_business uuid,p_booking uuid,p_attempt uuid,p_session text,p_fee uuid)
returns boolean language plpgsql security invoker set search_path=public as $$
declare a public.rental_deposit_checkout_attempts;
begin
 perform public.lock_booking_financial_operations(p_business,p_booking);
 perform 1 from public.bookings where id=p_booking and business_id=p_business for update;
 select * into a from public.rental_deposit_checkout_attempts where id=p_attempt and booking_id=p_booking and business_id=p_business and retired_at is null for update;
 if not found or a.session_id is distinct from p_session then return false; end if;
 if p_fee is not null then
  if not exists(select 1 from public.platform_fee_reservations where id=p_fee and business_id=p_business) then raise exception 'Fee tenant mismatch'; end if;
  if not public.release_platform_fee_reservation(p_fee,'stripe-release:rental-deposit:'||a.id,'checkout_expired') then raise exception 'Fee requires reconciliation'; end if;
 end if;
 update public.p0_booking_checkout_claims set status='expired',updated_at=now()
  where id=a.checkout_claim_id and business_id=p_business and booking_id=p_booking and status='active' and session_id=p_session;
 update public.rental_deposit_checkout_attempts set retired_at=now() where id=a.id;
 update public.bookings set stripe_checkout_session_id=null where id=p_booking and business_id=p_business and stripe_checkout_session_id=p_session;
 return true;
end $$;
revoke all on function public.claim_rental_deposit_attempt(uuid,uuid,text,bigint),public.finish_rental_deposit_attempt(uuid,uuid,uuid,text,timestamptz,boolean,boolean),public.retire_rental_deposit_attempt(uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_rental_deposit_attempt(uuid,uuid,text,bigint),public.finish_rental_deposit_attempt(uuid,uuid,uuid,text,timestamptz,boolean,boolean),public.retire_rental_deposit_attempt(uuid,uuid,uuid,text,uuid) to service_role;

-- Each payment-request delivery has its own revocable token. Other manage links
-- retain their single-active-token constraint. Explicit revocation still revokes all.
drop index public.booking_manage_tokens_one_active;
create unique index booking_manage_tokens_one_active on public.booking_manage_tokens(booking_id)
 where revoked_at is null and source<>'payment_request';
