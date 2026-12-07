begin;
set local statement_timeout='30s';
set local lock_timeout='5s';
select pg_advisory_xact_lock(hashtextextended('issue99:reservation117',0));
select 1 from bookings
 where id='00000000-0000-0000-0000-000000000117'
   and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
   and status='confirmed'
 for update;
insert into payments(
 id,business_id,booking_id,invoice_id,job_id,provider,provider_account_id,
 provider_payment_intent_id,provider_charge_id,status,amount_cents,
 refunded_amount_cents,idempotency_key,currency,processing_fee_cents,
 platform_fee_cents,net_amount_cents,paid_at,created_at
) select
 '00000000-0000-0000-0000-000000000717',
 'cb25acc0-3623-4c06-9041-89a88f4ad6ed',
 '00000000-0000-0000-0000-000000000117',
 '00000000-0000-0000-0000-000000000317',
 '00000000-0000-0000-0000-000000000217',
 'stripe','acct_1U1bNhF1apbWeAN2',
 'pi_3UeiW9F1apbWeAN21Gh1tJBB',
 'ch_3UeiW9F1apbWeAN21XhqWuJi',
 'succeeded',9250,0,'issue99:reservation117:deposit',
 'USD',298,0,8952,'2026-11-22 21:41:51+00',now()
) on conflict (business_id,idempotency_key) do nothing;
update bookings
 set amount_paid_cents=18500,balance_due_cents=0,
     balance_charge_scheduled_for=null,status='confirmed'
 where id='00000000-0000-0000-0000-000000000117'
   and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
insert into booking_change_audit(
 id,booking_id,business_id,change_source,change_type,
 old_values,new_values,resulting_total_cents,resulting_balance_due_cents,
 payment_reference
) values(
 gen_random_uuid(),
 '00000000-0000-0000-0000-000000000117',
 'cb25acc0-3623-4c06-9041-89a88f4ad6ed',
 'system','issue99_historical_deposit_reconciliation',
 jsonb_build_object('amount_paid_cents',9250,'balance_due_cents',9250),
 jsonb_build_object('amount_paid_cents',18500,'balance_due_cents',0,
                    'status','confirmed','schedule_cleared',true),
 18500,0,'pi_3UeiW9F1apbWeAN21Gh1tJBB'
where not exists (
 select 1
 from booking_change_audit
 where booking_id='00000000-0000-0000-0000-000000000117'
   and change_type='issue99_historical_deposit_reconciliation'
);
commit;
