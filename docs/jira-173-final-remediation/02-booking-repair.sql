-- PROPOSAL. Requires separately approved fee reconciliation and explicit approval
-- of the canonical confirmation event and generated suggested operation windows.
-- No Stripe calls. Default rolls back. Run only as an authorized database operator.
\set ON_ERROR_STOP on
\if :{?approved}
\else
\quit
\endif
\if :approved
\else
\quit
\endif
\if :{?review_reference}
\else
\quit
\endif
\if :{?commit}
\else
\set commit false
\endif
begin;
select set_config('jira173.repair_review', :'review_reference',true);
do $$
declare b public.bookings%rowtype; p public.payments%rowtype; j public.jobs%rowtype;
begin
 select * into strict b from public.bookings where id='177e60a6-8af3-4269-a853-2d311ca4309b'
  and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and booking_number=185 for update;
 select * into strict p from public.payments where id='16f83ef7-7b57-4cf9-b7aa-d205c4325807'
  and business_id=b.business_id and booking_id=b.id for update;
 select * into strict j from public.jobs where id=b.job_id and business_id=b.business_id for update;
 if nullif(current_setting('jira173.repair_review'),'') is null or b.job_id is distinct from '6079d99d-1f7e-429f-b4eb-635c9a04fbe4'::uuid
  or b.status is distinct from 'pending_payment' or b.agreement_accepted_at is null
  or b.payment_reconciliation_status is distinct from 'clear' or b.total_cents is distinct from 21119
  or b.deposit_cents is distinct from 10560 or b.amount_paid_cents is distinct from 10560
  or b.balance_due_cents is distinct from 10559 or b.final_payment_authorized_at is not null
  or b.stripe_customer_id is not null or b.stripe_payment_method_id is not null or b.balance_charge_scheduled_for is not null
  or b.tax_snapshot#>>'{taxLifecycle,recognition}' is not null or b.rental_starts_at is distinct from '2026-12-25 07:00Z'::timestamptz
  or b.rental_ends_at is distinct from '2026-12-26 06:59Z'::timestamptz
  or p.provider is distinct from 'stripe' or p.status is distinct from 'succeeded'
  or p.payment_purpose is distinct from 'deposit' or p.amount_cents is distinct from 10560
  or p.refunded_amount_cents is distinct from 0 or p.currency::text is distinct from 'USD'
  or p.customer_id is distinct from b.customer_id or p.job_id is distinct from b.job_id or p.invoice_id is not null
  or p.provider_checkout_session_id is distinct from b.stripe_checkout_session_id
  or p.provider_payment_intent_id is null or p.provider_charge_id is null
  or (b.stripe_payment_intent_id is not null and b.stripe_payment_intent_id is distinct from p.provider_payment_intent_id)
  or p.idempotency_key is distinct from 'rental:'||p.provider_account_id||':'||p.provider_payment_intent_id
  or (select count(*) from public.payments x where x.business_id=b.business_id and x.booking_id=b.id)<>1
  or p.processing_fee_cents is distinct from 336 or p.platform_fee_cents is distinct from 0 or p.net_amount_cents is distinct from 10224
  or not exists(select 1 from public.business_payment_accounts a where a.business_id=b.business_id
       and a.provider='stripe' and a.provider_account_id=p.provider_account_id)
  or not exists(select 1 from public.billing_audit_events a where a.business_id=b.business_id and a.payment_id=p.id
       and a.event_type='stripe_processing_fee_corrected')
  or j.status is distinct from 'scheduled' or j.payment_status is distinct from 'unpaid'
  or not exists(select 1 from public.booking_confirmation_origins o where o.business_id=b.business_id and o.booking_id=b.id)
  or exists(select 1 from public.booking_confirmation_events e where e.business_id=b.business_id and e.booking_id=b.id and e.event_type='booking_confirmed')
  or exists(select 1 from public.rental_operations r where r.business_id=b.business_id and r.booking_id=b.id)
  or exists(select 1 from public.rental_return_holds h where h.business_id=b.business_id and h.booking_id=b.id) then
  raise exception 'Repair preconditions changed; stop and review';
 end if;
 perform public.confirm_legacy_rental_booking(b.business_id,b.id,jsonb_build_object(
  'stripe_checkout_session_id',b.stripe_checkout_session_id,'stripe_payment_intent_id',p.provider_payment_intent_id,
  'deposit_cents',b.deposit_cents,'amount_paid_cents',b.amount_paid_cents,'balance_due_cents',b.balance_due_cents));
 update public.jobs set payment_status='partially_paid' where id=j.id and business_id=b.business_id and payment_status='unpaid';
 if not found then raise exception 'Job changed; stop'; end if;
 if not exists(select 1 from public.bookings where id=b.id and business_id=b.business_id and status='confirmed'
      and amount_paid_cents=10560 and balance_due_cents=10559)
  or (select count(*) from public.rental_operations where business_id=b.business_id and booking_id=b.id)<>2 then
  raise exception 'Canonical confirmation or operation generation incomplete';
 end if;
 if not exists(select 1 from public.rental_operations where business_id=b.business_id and booking_id=b.id
    and operation_type='delivery' and starts_at=b.rental_starts_at and ends_at=b.rental_starts_at+interval '2 hours' and not schedule_confirmed)
  or not exists(select 1 from public.rental_operations where business_id=b.business_id and booking_id=b.id
    and operation_type='pickup' and starts_at=b.rental_ends_at-interval '2 hours' and ends_at=b.rental_ends_at and not schedule_confirmed)
  or not exists(select 1 from public.booking_confirmation_events where business_id=b.business_id and booking_id=b.id
    and event_type='booking_confirmed') then
  raise exception 'Generated windows or confirmation event changed; stop and review';
 end if;
 -- Resolve the existing internal failure alert without creating a notification.
 update public.business_notifications set status='resolved',resolved_at=now(),updated_at=now(),
  metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('bookingId',b.id,'jobId',j.id,'retryState','reconciled')
 where business_id=b.business_id and external_resource_id=b.id
  and dedupe_key='paid-booking-job-failure:'||b.id::text and status in ('unread','read');
 -- Future webhook retries must not automatically resend customer communications.
 insert into public.billing_audit_events(business_id,customer_id,job_id,payment_id,event_type,metadata)
 values(b.business_id,b.customer_id,b.job_id,p.id,'rental_booking_reconciled',
  jsonb_build_object('booking_id',b.id,'communication_policy','no_automatic_resend',
    'source','approved_targeted_repair','review_reference',current_setting('jira173.repair_review'),'operator_db_role',session_user,'fee_audit_required',true));

end $$;
\if :commit
commit;
\else
rollback;
\endif
