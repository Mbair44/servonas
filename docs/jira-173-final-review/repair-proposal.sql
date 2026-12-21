-- PROPOSAL ONLY. Never run without separate approval of the payment reconciliation,
-- confirmation notification side effects and generated operation schedules.
-- Requires psql -v approved=true after independent Stripe verification.
-- Default ends with ROLLBACK. A separately reviewed execution must explicitly replace it.
\set ON_ERROR_STOP on
\if :{?approved}
\else
\set approved false
\endif
\if :approved
\else
\echo 'No authorization supplied; nothing executed.'
\quit
\endif
begin;
do $$
declare
 b public.bookings%rowtype;
 p public.payments%rowtype;
 j public.jobs%rowtype;
begin
 select * into strict b from public.bookings
 where id='177e60a6-8af3-4269-a853-2d311ca4309b'
   and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and booking_number=185
 for update;
 if b.status<>'pending_payment' or b.agreement_accepted_at is null
    or b.payment_reconciliation_status<>'clear' or b.total_cents<>21119
    or b.deposit_cents<>10560 or b.amount_paid_cents<>10560 or b.balance_due_cents<>10559
    or b.job_id is null or b.stripe_checkout_session_id is null then
  raise exception 'Booking changed; stop and review';
 end if;
 select * into strict p from public.payments
 where business_id=b.business_id and booking_id=b.id and job_id=b.job_id
  and customer_id=b.customer_id and provider='stripe' and status='succeeded'
  and payment_purpose='deposit' and amount_cents=b.deposit_cents
  and upper(currency)='USD' and provider_checkout_session_id=b.stripe_checkout_session_id
  and provider_payment_intent_id is not null
  and provider_account_id=(select provider_account_id from public.business_payment_accounts
                           where business_id=b.business_id and provider='stripe')
 for update;
 -- Fee discrepancy must be resolved through the approved ledger reconciliation process first.
 if p.processing_fee_cents is distinct from 336 or p.platform_fee_cents is distinct from 0
    or p.net_amount_cents is distinct from 10224 then
  raise exception 'Stripe fee reconciliation required before repair';
 end if;
 select * into strict j from public.jobs where id=b.job_id and business_id=b.business_id for update;
 if j.status<>'scheduled' or j.payment_status<>'unpaid'
    or exists(select 1 from public.rental_operations where business_id=b.business_id and booking_id=b.id) then
  raise exception 'Job or operations changed; stop and review';
 end if;
 -- Canonical confirmation can create notification events and rental operations.
 perform public.confirm_legacy_rental_booking(b.business_id,b.id,jsonb_build_object(
  'stripe_checkout_session_id',b.stripe_checkout_session_id,
  'stripe_payment_intent_id',p.provider_payment_intent_id,
  'deposit_cents',b.deposit_cents,'amount_paid_cents',b.amount_paid_cents,'balance_due_cents',b.balance_due_cents));
 update public.jobs set payment_status='partially_paid'
 where id=b.job_id and business_id=b.business_id and payment_status='unpaid';
 if not exists(select 1 from public.rental_operations where business_id=b.business_id and booking_id=b.id) then
  raise exception 'Canonical operation generation did not occur';
 end if;
end $$;
-- Deliberate safety default. Review all effects before considering COMMIT.
rollback;
