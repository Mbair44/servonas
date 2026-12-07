with x as (
 select
  count(*) filter(where provider_payment_intent_id='pi_3UeiW9F1apbWeAN21Gh1tJBB') deposit_rows,
  count(*) filter(where provider_payment_intent_id='pi_3UjjspF1apbWeAN213GiYCWG') final_rows,
  count(*) filter(where provider_payment_intent_id='pi_3UeiW9F1apbWeAN21Gh1tJBB' and amount_cents=9250 and processing_fee_cents=298 and platform_fee_cents=0 and net_amount_cents=8952 and refunded_amount_cents=0) exact_deposit,
  count(*) filter(where provider_payment_intent_id='pi_3UjjspF1apbWeAN213GiYCWG' and id='00000000-0000-0000-0000-000000000417') exact_final
 from payments where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
), b as (
 select * from bookings where id='00000000-0000-0000-0000-000000000117'
), a as (
 select count(*) audit_rows from booking_change_audit
 where booking_id=b.id and change_type='issue99_historical_deposit_reconciliation'
)
select jsonb_build_object(
 'deposit_rows',x.deposit_rows,'final_rows',x.final_rows,
 'exact_deposit',x.exact_deposit,'exact_final',x.exact_final,
 'amount_paid_cents',b.amount_paid_cents,'balance_due_cents',b.balance_due_cents,
 'status',b.status,'schedule',b.balance_charge_scheduled_for,
 'audit_rows',a.audit_rows,
 'pass',x.deposit_rows=1 and x.final_rows=1 and x.exact_deposit=1
   and x.exact_final=1 and b.amount_paid_cents=18500
   and b.balance_due_cents=0 and b.status='confirmed'
   and b.balance_charge_scheduled_for is null and a.audit_rows=2
) result
from x,b,a;
