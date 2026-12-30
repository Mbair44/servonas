begin;
alter table public.payments
  alter column processing_fee_cents drop not null,
  alter column platform_fee_cents drop not null,
  alter column net_amount_cents drop not null,
  add column fee_reconciliation_status text not null default 'reconciled';
alter table public.payments add constraint payments_fee_reconciliation_state check (
 (fee_reconciliation_status='reconciled' and processing_fee_cents is not null and platform_fee_cents is not null and net_amount_cents is not null)
 or (fee_reconciliation_status='pending' and provider='stripe' and payment_purpose='deposit'
 and processing_fee_cents is null and platform_fee_cents is null and net_amount_cents is null)
);
-- The existing ledger RPC accepts nullable fee arguments for verified deposits.
create function public.mark_rental_deposit_fee_state() returns trigger
language plpgsql set search_path=public as $$
begin
 if new.provider='stripe' and new.payment_purpose='deposit'
 and new.processing_fee_cents is null and new.platform_fee_cents is null and new.net_amount_cents is null then
  new.fee_reconciliation_status:='pending';
 end if;
 return new;
end $$;
create trigger mark_rental_deposit_fee_state before insert on public.payments
 for each row execute function public.mark_rental_deposit_fee_state();
revoke all on function public.mark_rental_deposit_fee_state() from public;
create function public.reconcile_rental_deposit_fees(
 p_business uuid,p_payment uuid,p_account text,p_intent text,p_charge text,
 p_amount bigint,p_processing bigint,p_platform bigint,p_net bigint
) returns boolean language plpgsql security definer set search_path=public as $$
declare p public.payments%rowtype;
begin
 select * into p from public.payments where id=p_payment and business_id=p_business for update;
 if not found or p.provider is distinct from 'stripe' or p.payment_purpose is distinct from 'deposit'
 or p.provider_account_id is distinct from p_account or p.provider_payment_intent_id is distinct from p_intent
 or p.provider_charge_id is distinct from p_charge or p.amount_cents is distinct from p_amount
 or p.status is distinct from 'succeeded' or p.refunded_amount_cents<>0
 or p_processing is null or p_platform is null or p_net is null or p_processing<0 or p_platform<0
 or p_net<0 or p_net<>p_amount-p_processing-p_platform then
 raise exception 'Deposit fee evidence conflict' using errcode='22023';
 end if;
 if p.fee_reconciliation_status='reconciled' then
  if p.processing_fee_cents<>p_processing or p.platform_fee_cents<>p_platform or p.net_amount_cents<>p_net then
   raise exception 'Conflicting reconciled fees' using errcode='22023';
  end if;
  return false;
 end if;
 update public.payments set processing_fee_cents=p_processing,platform_fee_cents=p_platform,
 net_amount_cents=p_net,fee_reconciliation_status='reconciled',updated_at=now() where id=p.id;
 return true;
end $$;
revoke all on function public.reconcile_rental_deposit_fees(uuid,uuid,text,text,text,bigint,bigint,bigint,bigint) from public,anon,authenticated;
grant execute on function public.reconcile_rental_deposit_fees(uuid,uuid,text,text,text,bigint,bigint,bigint,bigint) to service_role;
commit;
