with b as (
 select * from bookings where id='00000000-0000-0000-0000-000000000117'
), x as (
 select
  count(*) filter(where provider_payment_intent_id='pi_3UeiW9F1apbWeAN21Gh1tJBB') deposit_rows,
  count(*) filter(where provider_payment_intent_id='pi_3UjjspF1apbWeAN213GiYCWG') final_rows,
  count(*) filter(where provider_payment_intent_id='pi_3UeiW9F1apbWeAN21Gh1tJBB' and amount_cents=9250 and processing_fee_cents=298 and platform_fee_cents=0 and net_amount_cents=8952 and refunded_amount_cents=0) exact_deposit,
  count(*) filter(where provider_payment_intent_id='pi_3UjjspF1apbWeAN213GiYCWG' and id='00000000-0000-0000-0000-000000000417') exact_final
 from payments where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
), a as (
 select count(*) audit_rows from booking_change_audit
 where booking_id=(select id from b) and change_type='issue99_historical_deposit_reconciliation'
), i as (
 select count(*) invoice_rows from invoices where id='00000000-0000-0000-0000-000000000317'
   and status='paid' and amount_paid_cents=18500 and balance_due_cents=0
), al as (
 select count(*) allocation_rows from platform_payment_allocations
  where provider_payment_intent_id='pi_3UjjspF1apbWeAN213GiYCWG'
    and provider_charge_id='ch_3UjjspF1apbWeAN213w8cNJx'
), t as (
 select count(*) filter(where amount_paid_cents=0 and balance_due_cents=5000
   and balance_charge_scheduled_for is not null) tenant2_unchanged,
   count(*) tenant2_rows from bookings where business_id<>'cb25acc0-3623-4c06-9041-89a88f4ad6ed'
)
select jsonb_build_object(
 'deposit_rows',x.deposit_rows,'final_rows',x.final_rows,
 'exact_deposit',x.exact_deposit,'exact_final',x.exact_final,
 'amount_paid_cents',b.amount_paid_cents,'balance_due_cents',b.balance_due_cents,
 'status',b.status,'schedule',b.balance_charge_scheduled_for,
 'audit_rows',a.audit_rows,
 'invoice_rows',i.invoice_rows,'allocation_rows',al.allocation_rows,
 'tenant2_rows',t.tenant2_rows,'tenant2_unchanged',t.tenant2_unchanged,
 'pass',x.deposit_rows=1 and x.final_rows=1 and x.exact_deposit=1
   and x.exact_final=1 and b.amount_paid_cents=18500
   and b.balance_due_cents=0 and b.status='confirmed'
   and b.balance_charge_scheduled_for is null and a.audit_rows=1
   and i.invoice_rows=1 and al.allocation_rows=1 and t.tenant2_unchanged=t.tenant2_rows
) result
from x,b,a,i,al,t;
