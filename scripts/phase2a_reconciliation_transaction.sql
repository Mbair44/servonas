begin;
set local statement_timeout='30s';
set local lock_timeout='5s';
select pg_advisory_xact_lock(hashtextextended('issue99:reservation117',0));
do $$
declare
  b bookings%rowtype;
  dep payment_webhook_events%rowtype;
  final_payment payments%rowtype;
  final_evidence payment_webhook_events%rowtype;
  deposit_payment payments%rowtype;
  inv invoices%rowtype;
  allocation platform_payment_allocations%rowtype;
  before_paid integer;
  before_balance integer;
begin
  select * into b from bookings
   where id='00000000-0000-0000-0000-000000000117'
     and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
   for update;
  if not found then raise exception 'unexpected booking identity'; end if;
  if b.status <> 'confirmed' or b.total_cents <> 18500 or b.refunded_cents <> 0
     or not ((b.amount_paid_cents=9250 and b.balance_due_cents=9250)
             or (b.amount_paid_cents=18500 and b.balance_due_cents=0)) then
    raise exception 'unexpected booking financial or lifecycle state: %', row_to_json(b);
  end if;
  before_paid := b.amount_paid_cents;
  before_balance := b.balance_due_cents;

  select * into dep from payment_webhook_events
   where provider='stripe' and provider_account_id='acct_fixture_csb'
     and event_type='payment_intent.succeeded' and processing_status='processed'
     and safe_metadata->>'payment_intent_id'='pi_3UeiW9F1apbWeAN21Gh1tJBB'
     and (safe_metadata->>'amount_cents')::integer=9250
     and coalesce((safe_metadata->>'processing_fee_cents')::integer,0)=298
     and coalesce((safe_metadata->>'application_fee_cents')::integer,0)=0
     and coalesce((safe_metadata->>'refunded_amount_cents')::integer,0)=0;
  if not found then raise exception 'authoritative deposit provider evidence missing'; end if;

  select * into final_payment from payments
   where id='00000000-0000-0000-0000-000000000417'
     and business_id=b.business_id and provider='stripe'
     and provider_account_id='acct_fixture_csb'
     and provider_payment_intent_id='pi_3UjjspF1apbWeAN213GiYCWG'
     and provider_charge_id='ch_3UjjspF1apbWeAN213w8cNJx'
     and status='succeeded' and amount_cents=9250
     and refunded_amount_cents=0 and invoice_id='00000000-0000-0000-0000-000000000317'
     and job_id='00000000-0000-0000-0000-000000000217';
  if not found then raise exception 'final payment identity or relationship conflict'; end if;
  select * into final_evidence from payment_webhook_events
   where provider='stripe' and provider_account_id='acct_fixture_csb'
     and event_type='payment_intent.succeeded' and processing_status='processed'
     and safe_metadata->>'payment_intent_id'=final_payment.provider_payment_intent_id
     and (safe_metadata->>'amount_cents')::integer=final_payment.amount_cents
     and coalesce((safe_metadata->>'processing_fee_cents')::integer,0)=final_payment.processing_fee_cents
     and coalesce((safe_metadata->>'application_fee_cents')::integer,0)=final_payment.platform_fee_cents
     and coalesce((safe_metadata->>'refunded_amount_cents')::integer,0)=final_payment.refunded_amount_cents;
  if not found then raise exception 'final payment provider evidence or fee conflict'; end if;
  select * into inv from invoices where id='00000000-0000-0000-0000-000000000317'
    and business_id=b.business_id and job_id='00000000-0000-0000-0000-000000000217'
    and status='paid' and amount_paid_cents=18500 and balance_due_cents=0;
  if not found then raise exception 'invoice allocation or balance conflict'; end if;
  select * into allocation from platform_payment_allocations
    where business_id=b.business_id and provider_payment_intent_id=final_payment.provider_payment_intent_id
      and provider_charge_id=final_payment.provider_charge_id;
  if not found or allocation.charged_amount_cents<>final_payment.amount_cents
     or allocation.provider_charge_id<>final_payment.provider_charge_id then
    raise exception 'final payment allocation missing or changed';
  end if;

  select * into deposit_payment from payments
   where provider='stripe' and provider_account_id='acct_fixture_csb'
     and provider_payment_intent_id='pi_3UeiW9F1apbWeAN21Gh1tJBB';
  if found then
    if deposit_payment.business_id<>b.business_id or deposit_payment.booking_id<>b.id
       or deposit_payment.invoice_id<>inv.id or deposit_payment.job_id<>b.job_id
       or deposit_payment.provider_charge_id<>'ch_3UeiW9F1apbWeAN21XhqWuJi'
       or deposit_payment.status<>'succeeded' or deposit_payment.amount_cents<>9250
       or deposit_payment.refunded_amount_cents<>0 or deposit_payment.processing_fee_cents<>298
       or deposit_payment.platform_fee_cents<>0 or deposit_payment.net_amount_cents<>8952 then
      raise exception 'existing deposit payment identity or financial conflict';
    end if;
  else
    insert into payments(
      id,business_id,booking_id,invoice_id,job_id,provider,provider_account_id,
      provider_payment_intent_id,provider_charge_id,status,amount_cents,
      refunded_amount_cents,idempotency_key,currency,processing_fee_cents,
      platform_fee_cents,net_amount_cents,paid_at,created_at
    )
    select '00000000-0000-0000-0000-000000000717',b.business_id,b.id,inv.id,b.job_id,
      'stripe','acct_fixture_csb','pi_3UeiW9F1apbWeAN21Gh1tJBB','ch_3UeiW9F1apbWeAN21XhqWuJi',
      'succeeded',9250,0,'issue99:reservation117:deposit','USD',298,0,8952,
      '2026-11-22 21:41:51+00',now()
    where not exists (select 1 from payments p where p.business_id=b.business_id
      and p.idempotency_key='issue99:reservation117:deposit');
  end if;

  update bookings set amount_paid_cents=18500,balance_due_cents=0,
    balance_charge_scheduled_for=null
   where id=b.id and business_id=b.business_id and status=b.status
     and total_cents=b.total_cents and refunded_cents=b.refunded_cents;
  if not found then raise exception 'booking changed during reconciliation'; end if;
  insert into booking_change_audit(
    id,booking_id,business_id,change_source,change_type,old_values,new_values,
    resulting_total_cents,resulting_balance_due_cents,payment_reference
  ) select gen_random_uuid(),b.id,b.business_id,'system','issue99_historical_deposit_reconciliation',
    jsonb_build_object('amount_paid_cents',before_paid,'balance_due_cents',before_balance),
    jsonb_build_object('amount_paid_cents',18500,'balance_due_cents',0,'schedule_cleared',true),
    18500,0,'pi_3UeiW9F1apbWeAN21Gh1tJBB'
  where not exists (select 1 from booking_change_audit a where a.booking_id=b.id
    and a.business_id=b.business_id and a.change_type='issue99_historical_deposit_reconciliation');
end $$;
commit;
