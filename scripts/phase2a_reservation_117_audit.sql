begin read only;
set local statement_timeout='30s';
with target as (
 select 'cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid business_id,
 '00000000-0000-0000-0000-000000000117'::uuid booking_id,'pi_3UeiW9F1apbWeAN21Gh1tJBB' deposit_intent,
 'pi_3UjjspF1apbWeAN213GiYCWG' final_intent,
 'ch_3UjjspF1apbWeAN213w8cNJx' final_charge,9250 expected_leg,18500 expected_total
), b as (
 select b.* from bookings b,target t where b.business_id=t.business_id and b.id=t.booking_id
), p as (
 select p.*,case when p.provider_payment_intent_id=t.deposit_intent then 'deposit' else 'final' end leg
 from payments p,target t where p.business_id=t.business_id and
 (p.provider_payment_intent_id in(t.deposit_intent,t.final_intent) or p.provider_charge_id=t.final_charge)
), e as (
 select e.*,case when e.safe_metadata->>'payment_intent_id'=(select deposit_intent from target) then 'deposit' else 'final' end leg
 from payment_webhook_events e,target t where e.provider_account_id=(select provider_account_id from business_payment_accounts where business_id=t.business_id and provider='stripe')
 and e.processing_status='processed' and e.event_type='payment_intent.succeeded'
 and e.safe_metadata->>'payment_intent_id' in(t.deposit_intent,t.final_intent)
), s as (
 select
  (select count(*) from b)=1 booking_identity_ok,
  (select count(*) from p where leg='deposit' and status='succeeded')=0 missing_deposit_ledger,
  (select count(*) from p where leg='final' and status='succeeded' and amount_cents=(select expected_leg from target))=1 final_ledger_ok,
  (select count(*) from e where leg='deposit' and (safe_metadata->>'amount_cents')::int=(select expected_leg from target))=1 deposit_provider_ok,
  (select count(*) from e where leg='final' and (safe_metadata->>'amount_cents')::int=(select expected_leg from target))=1 final_provider_ok,
  (select status from (select status from invoices where job_id=(select job_id from b) limit 1)x)='paid' invoice_paid,
  (select balance_due_cents from (select balance_due_cents from invoices where job_id=(select job_id from b) limit 1)x)=0 invoice_zero,
  (select balance_due_cents from b)=9250 current_balance,
  (select balance_charge_scheduled_for from b) is not null obsolete_schedule,
  (select status from b)='confirmed' lifecycle_preserved
)
select 'phase2a_assertions' section,row_to_json(s)::jsonb result from s
union all
select 'phase2a_proposed_state',jsonb_build_object(
 'proposed_amount_paid_cents',18500,'proposed_balance_due_cents',0,
 'proposed_status',(select status from b),'schedule_cleared',true) result
from target
union all
select 'phase2a_audit_rows',jsonb_build_object(
 'booking_id',(select id from b),'tenant_id',(select business_id from target),
 'deposit_ledger_rows',(select count(*) from p where leg='deposit'),
 'final_ledger_rows',(select count(*) from p where leg='final'),
 'provider_account',(select provider_account_id from business_payment_accounts where business_id=(select business_id from target) and provider='stripe')) result
from target;
do $$
declare r record;
begin
 select * into r from (
  select (select count(*) from bookings where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and id='00000000-0000-0000-0000-000000000117')=1 a,
  (select count(*) from payments where provider_payment_intent_id='pi_3UeiW9F1apbWeAN21Gh1tJBB' and status='succeeded')=0 b,
  (select count(*) from payments where provider_payment_intent_id='pi_3UjjspF1apbWeAN213GiYCWG' and status='succeeded' and amount_cents=9250)=1 c,
  (select count(*) from payment_webhook_events where safe_metadata->>'payment_intent_id'='pi_3UeiW9F1apbWeAN21Gh1tJBB' and provider_account_id='acct_fixture_csb' and event_type='payment_intent.succeeded' and processing_status='processed')=1 d,
  (select count(*) from payment_webhook_events where safe_metadata->>'payment_intent_id'='pi_3UjjspF1apbWeAN213GiYCWG' and provider_account_id='acct_fixture_csb' and event_type='payment_intent.succeeded' and processing_status='processed')=1 e,
  (select status from invoices where job_id='00000000-0000-0000-0000-000000000217')='paid' f,
  (select balance_due_cents from invoices where job_id='00000000-0000-0000-0000-000000000217')=0 g,
  (select balance_charge_scheduled_for is not null from bookings where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and id='00000000-0000-0000-0000-000000000117') h,
  (select status from bookings where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and id='00000000-0000-0000-0000-000000000117')='confirmed' i
 ) q;
 if not (r.a and r.b and r.c and r.d and r.e and r.f and r.g and r.h and r.i) then
  raise exception 'Phase 2A fixture assertion failed: %',row_to_json(r);
 end if;
 raise notice 'Phase 2A fixture assertions: PASS';
end $$;
rollback;
