do $$
declare t uuid:='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
 b uuid:='00000000-0000-4000-8000-000000000011';
begin
 if (select count(*) from payments where booking_id=b)<>1
  or not exists(select 1 from bookings where id=b and status='confirmed' and amount_paid_cents=10560 and balance_due_cents=10559)
  or not exists(select 1 from jobs where id='00000000-0000-4000-8000-000000000012' and payment_status='partially_paid')
  or (select count(*) from rental_operations where booking_id=b)<>2
  or (select count(*) from booking_confirmation_events where booking_id=b and event_type='booking_confirmed')<>1
  or (select count(*) from booking_confirmation_events where booking_id=b and event_type='booking_payment_received')<>1 then
  raise exception 'Concurrent replay did not preserve canonical state';
 end if;
 begin
  perform record_rental_stripe_payment(t,b,null,null,null,'acct_fixture','pi_concurrent','cs_concurrent','ch_concurrent',10561,336,0,10225,'usd','card',now(),'deposit','rental:acct_fixture:pi_concurrent');
  raise exception 'Amount conflict accepted';
 exception when invalid_parameter_value then null; end;
 begin
  perform record_rental_stripe_payment(t,b,null,null,null,'acct_fixture','pi_concurrent','cs_wrong','ch_concurrent',10560,336,0,10224,'usd','card',now(),'deposit','rental:acct_fixture:pi_concurrent');
  raise exception 'Identity conflict accepted';
 exception when invalid_parameter_value then null; end;
 begin
  perform record_rental_stripe_payment(t,b,null,null,null,'acct_fixture','pi_concurrent','cs_concurrent','ch_concurrent',10560,0,0,10560,'usd','card',now(),'deposit','rental:acct_fixture:pi_concurrent');
  raise exception 'Fee conflict accepted';
 exception when invalid_parameter_value then null; end;
 begin
  perform record_rental_stripe_payment('00000000-0000-4000-8000-000000000099',b,null,null,null,'acct_fixture','pi_concurrent','cs_concurrent','ch_concurrent',10560,336,0,10224,'usd','card',now(),'deposit','rental:acct_fixture:pi_concurrent');
  raise exception 'Tenant conflict accepted';
 exception when no_data_found then null; end;
end $$;
do $$
begin
 if not exists(select 1 from bookings where id='177e60a6-8af3-4269-a853-2d311ca4309b'
    and status='confirmed' and amount_paid_cents=10560 and balance_due_cents=10559)
  or not exists(select 1 from jobs where id='6079d99d-1f7e-429f-b4eb-635c9a04fbe4' and payment_status='partially_paid')
  or not exists(select 1 from payments where id='16f83ef7-7b57-4cf9-b7aa-d205c4325807'
    and amount_cents=10560 and processing_fee_cents=336 and platform_fee_cents=0 and net_amount_cents=10224)
  or not exists(select 1 from business_notifications where dedupe_key='paid-booking-job-failure:177e60a6-8af3-4269-a853-2d311ca4309b' and status='resolved')
  or (select count(*) from billing_audit_events where payment_id='16f83ef7-7b57-4cf9-b7aa-d205c4325807' and event_type='stripe_processing_fee_corrected')<>1
  or not exists(select 1 from business_notifications where dedupe_key='paid-booking-job-failure:177e60a6-8af3-4269-a853-2d311ca4309b' and status='resolved')
  or (select count(*) from billing_audit_events where payment_id='16f83ef7-7b57-4cf9-b7aa-d205c4325807' and event_type='rental_booking_reconciled')<>1
  or (select count(*) from payments where booking_id='177e60a6-8af3-4269-a853-2d311ca4309b')<>1
  or (select count(*) from rental_operations where booking_id='177e60a6-8af3-4269-a853-2d311ca4309b' and not schedule_confirmed)<>2
  or (select count(*) from booking_confirmation_events where booking_id='177e60a6-8af3-4269-a853-2d311ca4309b' and event_type='booking_confirmed')<>1
  or (select count(*) from booking_confirmation_events where booking_id='177e60a6-8af3-4269-a853-2d311ca4309b' and event_type='booking_payment_received')<>1 then
  raise exception 'Targeted repair state or side effects incorrect';
 end if;
end $$;
