do $$
declare b uuid:='00000000-0000-0000-0000-000000000001'; k uuid:='00000000-0000-0000-0000-000000000003';
 j uuid:='00000000-0000-0000-0000-000000000002';
begin
 perform record_rental_stripe_payment(b,k,null,j,null,'acct_test','pi_recovery','cs_recovery','ch_recovery',
  9250,300,0,8950,'USD','card',now(),'balance','recovery-key');
 perform record_rental_stripe_payment(b,k,null,j,null,'acct_test','pi_recovery','cs_recovery','ch_recovery',
  9250,300,0,8950,'USD','card',now(),'balance','recovery-key');
 if (select balance_due_cents from bookings where id=k)<>0
  or (select amount_paid_cents from bookings where id=k)<>18500
  or (select payment_status from jobs where id=j)<>'paid'
  or (select status from jobs where id=j)<>'completed'
  or (select count(*) from payments where provider_payment_intent_id='pi_recovery')<>1
  or exists(select 1 from payment_failure_incidents where resolved_at is null)
  or (payment_failure_summary(b)->>'bookings')::int<>0
  or exists(select 1 from payment_failure_deliveries where payment_failure_delivery_context(id) is not null)
 then raise exception 'Recovery did not resolve incidents exactly once'; end if;
end$$;
