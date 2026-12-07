begin;
set local statement_timeout='30s';
update bookings
 set amount_paid_cents=1,balance_due_cents=18499
 where id='00000000-0000-0000-0000-000000000117'
   and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
rollback;
select case when amount_paid_cents=9250 and balance_due_cents=9250
  and status='confirmed' and balance_charge_scheduled_for is not null
 then 'PASS' else 'FAIL' end as rollback_assertion
from bookings where id='00000000-0000-0000-0000-000000000117';
