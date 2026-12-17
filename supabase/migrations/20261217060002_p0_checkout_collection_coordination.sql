-- Coordinate hosted booking checkout with completion and invoice collection.
begin;
create table public.p0_booking_checkout_claims(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,booking_id uuid not null,
 amount_cents bigint not null check(amount_cents>0),request_key text not null,session_id text,
 status text not null default 'active' check(status in ('active','paid','expired')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 foreign key(business_id,booking_id) references public.bookings(business_id,id),
 unique(business_id,booking_id,request_key)
);
create unique index p0_one_active_booking_checkout on public.p0_booking_checkout_claims(business_id,booking_id) where status='active';
alter table public.p0_booking_checkout_claims enable row level security;
revoke all on public.p0_booking_checkout_claims from public,anon,authenticated;
grant select,insert,update on public.p0_booking_checkout_claims to service_role;
create function public.claim_p0_booking_checkout(p_business uuid,p_booking uuid,p_amount bigint,p_request text)
returns uuid language plpgsql security definer set search_path=public as $$
declare b public.bookings; c public.p0_booking_checkout_claims; result uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select * into b from public.bookings where business_id=p_business and id=p_booking for update;
 if p_amount is null or p_amount<=0 or nullif(p_request,'') is null or p_amount>coalesce(b.balance_due_cents,0)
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
create function public.guard_p0_collection_claims() returns trigger
language plpgsql security definer set search_path=public as $$
declare b uuid; j uuid;
begin
 if new.job_id is null and new.booking_id is null and new.invoice_id is null then return new; end if;
 j:=new.job_id;
 if j is null and new.invoice_id is not null then
  select job_id into j from public.invoices where id=new.invoice_id and business_id=new.business_id;
 end if;
 b:=new.booking_id;
 if b is null and j is not null then
  select id into b from public.bookings where business_id=new.business_id and job_id=j order by created_at desc limit 1;
 end if;
 if b is not null then perform public.lock_booking_financial_operations(new.business_id,b);
 elsif new.invoice_id is not null then
  perform 1 from public.invoices where id=new.invoice_id and business_id=new.business_id for update;
 end if;
 if b is not null and exists(select 1 from public.p0_booking_checkout_claims c where c.business_id=new.business_id
   and c.booking_id=b and c.status='active' and (new.provider_checkout_session_id is null or c.session_id is distinct from new.provider_checkout_session_id)) then
  raise exception 'Booking checkout requires reconciliation' using errcode='55000';
 end if;
 if new.status in ('pending','processing','requires_action','succeeded') and exists(
  select 1 from public.payments p where p.business_id=new.business_id and
   ((j is not null and p.job_id=j) or (new.invoice_id is not null and p.invoice_id=new.invoice_id))
   and p.status in ('pending','processing','requires_action') and p.id is distinct from new.id
 ) then raise exception 'Another payment is pending' using errcode='55000'; end if;
 return new;
end $$;
create trigger p0_guard_collection_claims before insert on public.payments for each row execute function public.guard_p0_collection_claims();
-- Completion claims use the same booking lock and must respect hosted checkout.
create function public.guard_p0_completion_checkout() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if exists(select 1 from public.bookings b join public.p0_booking_checkout_claims c on c.booking_id=b.id and c.business_id=b.business_id
   where b.business_id=new.business_id and b.job_id=new.job_id and c.status='active') then
  raise exception 'Hosted checkout requires reconciliation' using errcode='55000';
 end if;
 return new;
end $$;
create trigger p0_guard_completion_checkout before insert on public.completed_job_payment_operations
 for each row execute function public.guard_p0_completion_checkout();
revoke all on function public.claim_p0_booking_checkout(uuid,uuid,bigint,text),public.guard_p0_collection_claims(),public.guard_p0_completion_checkout() from public,anon,authenticated;
grant execute on function public.claim_p0_booking_checkout(uuid,uuid,bigint,text) to service_role;
commit;
