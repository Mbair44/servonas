-- PROPOSAL. Run only as an authorized database operator after independent Stripe
-- verification and separate approval. No provider calls or customer messages.
-- Required psql variables: approved=true, verified_account, verified_intent,
-- verified_charge, verified_balance_transaction, review_reference.
-- Set commit=true only for the separately authorized execution. Default rolls back.
\set ON_ERROR_STOP on
\if :{?approved}
\else
\echo 'Approval required; no SQL executed.'
\quit
\endif
\if :approved
\else
\quit
\endif
\if :{?verified_account}
\else
\quit
\endif
\if :{?verified_intent}
\else
\quit
\endif
\if :{?verified_charge}
\else
\quit
\endif
\if :{?verified_balance_transaction}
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
select set_config('jira173.account', :'verified_account',true),
 set_config('jira173.intent', :'verified_intent',true),
 set_config('jira173.charge', :'verified_charge',true),
 set_config('jira173.balance', :'verified_balance_transaction',true),
 set_config('jira173.review', :'review_reference',true);
do $$
declare b public.bookings%rowtype; p public.payments%rowtype;
begin
 if nullif(current_setting('jira173.review'),'') is null or nullif(current_setting('jira173.balance'),'') is null then
  raise exception 'Verified evidence and review reference required';
 end if;
 select * into strict b from public.bookings where id='177e60a6-8af3-4269-a853-2d311ca4309b'
  and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and booking_number=185 for update;
 select * into strict p from public.payments where id='16f83ef7-7b57-4cf9-b7aa-d205c4325807'
  and business_id=b.business_id and booking_id=b.id for update;
 if b.job_id is distinct from '6079d99d-1f7e-429f-b4eb-635c9a04fbe4'::uuid
  or b.status is distinct from 'pending_payment' or b.total_cents is distinct from 21119
  or b.stripe_checkout_session_id is null or b.amount_paid_cents is distinct from 10560 or b.balance_due_cents is distinct from 10559
  or b.deposit_cents is distinct from 10560 or b.payment_reconciliation_status is distinct from 'clear'
  or p.provider is distinct from 'stripe' or p.status is distinct from 'succeeded'
  or p.payment_purpose is distinct from 'deposit' or p.currency::text is distinct from 'USD'
  or p.customer_id is distinct from b.customer_id or p.job_id is distinct from b.job_id or p.invoice_id is not null
  or p.amount_cents is distinct from 10560 or p.refunded_amount_cents is distinct from 0
  or p.provider_checkout_session_id is distinct from b.stripe_checkout_session_id
  or p.provider_account_id is distinct from current_setting('jira173.account')
  or p.provider_payment_intent_id is distinct from current_setting('jira173.intent')
  or p.provider_charge_id is distinct from current_setting('jira173.charge')
  or p.idempotency_key is distinct from 'rental:'||current_setting('jira173.account')||':'||current_setting('jira173.intent')
  or not exists(select 1 from public.business_payment_accounts a where a.business_id=b.business_id
      and a.provider='stripe' and a.provider_account_id=p.provider_account_id) then
  raise exception 'Payment or booking identity changed; stop';
 end if;
 if p.processing_fee_cents=336 and p.platform_fee_cents=0 and p.net_amount_cents=10224
    and exists(select 1 from public.billing_audit_events a where a.business_id=b.business_id and a.payment_id=p.id
     and a.event_type='stripe_processing_fee_corrected' and a.metadata->>'balance_transaction'=current_setting('jira173.balance')
     and a.metadata->>'review_reference'=current_setting('jira173.review')) then return; end if;
 if p.processing_fee_cents is distinct from 0 or p.platform_fee_cents is distinct from 0 or p.net_amount_cents is distinct from 10560 then
  raise exception 'Unexpected ledger fee state; stop';
 end if;
 update public.payments set processing_fee_cents=336,net_amount_cents=10224
  where id=p.id and business_id=b.business_id;
 insert into public.billing_audit_events(business_id,customer_id,job_id,payment_id,event_type,metadata)
 values(b.business_id,b.customer_id,b.job_id,p.id,'stripe_processing_fee_corrected',
  jsonb_build_object('booking_id',b.id,'account',p.provider_account_id,'payment_intent',p.provider_payment_intent_id,
   'charge',p.provider_charge_id,'balance_transaction',current_setting('jira173.balance'),
   'review_reference',current_setting('jira173.review'),'operator_db_role',session_user,'source','verified_stripe_connect',
   'before',jsonb_build_object('processing_fee_cents',p.processing_fee_cents,'platform_fee_cents',p.platform_fee_cents,'net_amount_cents',p.net_amount_cents),
   'after',jsonb_build_object('processing_fee_cents',336,'platform_fee_cents',0,'net_amount_cents',10224)));
end $$;
\if :commit
commit;
\else
rollback;
\endif
