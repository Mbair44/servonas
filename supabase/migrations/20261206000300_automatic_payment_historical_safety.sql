-- #99 Phase 1B: never infer historical non-payment from an incomplete ledger.
begin;

alter table public.bookings
  add column if not exists payment_reconciliation_status text not null default 'clear',
  add column if not exists payment_reconciliation_reason text;
alter table public.bookings drop constraint if exists bookings_payment_reconciliation_status_check;
alter table public.bookings add constraint bookings_payment_reconciliation_status_check
  check (payment_reconciliation_status in ('clear','reconciliation_required'));
create index if not exists bookings_payment_reconciliation_idx
  on public.bookings(business_id,payment_reconciliation_status)
  where payment_reconciliation_status='reconciliation_required';

create or replace function public.guard_automatic_rental_collection(
  p_business_id uuid,p_booking_id uuid,p_invoice_id uuid
) returns boolean language plpgsql security definer set search_path=public as $$
declare b public.bookings%rowtype; i public.invoices%rowtype; v_ledger bigint; v_evidence bigint;
begin
  if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
  select * into b from public.bookings where id=p_booking_id and business_id=p_business_id for update;
  if not found then raise exception 'Booking not found' using errcode='P0002'; end if;
  if b.payment_reconciliation_status='reconciliation_required' then return false; end if;
  select coalesce(sum(greatest(amount_cents-coalesce(refunded_amount_cents,0),0)),0) into v_ledger
    from public.payments
   where business_id=p_business_id and booking_id=p_booking_id
     and status in ('succeeded','partially_refunded','refunded');
  select * into i from public.invoices where id=p_invoice_id and business_id=p_business_id for update;
  v_evidence:=greatest(coalesce(b.amount_paid_cents,0),coalesce(i.amount_paid_cents,0));
  if v_evidence>0 and v_ledger<v_evidence then
    update public.bookings set payment_reconciliation_status='reconciliation_required',payment_reconciliation_reason='Historical payment aggregate exists without canonical ledger evidence',updated_at=now() where id=b.id;
    insert into public.billing_audit_events(business_id,customer_id,job_id,invoice_id,event_type,metadata)
    select p_business_id,b.customer_id,b.job_id,p_invoice_id,'payment_reconciliation_required',
      jsonb_build_object('reason','historical_ledger_gap','aggregate_evidence_cents',v_evidence,'ledger_cents',v_ledger)
    where not exists (select 1 from public.billing_audit_events e
      where e.business_id=p_business_id and e.invoice_id=p_invoice_id
        and e.event_type='payment_reconciliation_required');
    return false;
  end if;
  return true;
end $$;
revoke all on function public.guard_automatic_rental_collection(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.guard_automatic_rental_collection(uuid,uuid,uuid) to service_role;
commit;
