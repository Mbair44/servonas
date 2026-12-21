do $$
declare
 b uuid:='00000000-0000-4000-8000-000000000001';
 t uuid:='00000000-0000-4000-8000-000000000002';
 j uuid:='00000000-0000-4000-8000-000000000003';
 p uuid;
begin
 insert into bookings(id,business_id,job_id,status,total_cents,deposit_cents,amount_paid_cents,balance_due_cents)
 values(b,t,j,'pending_payment',21119,10560,0,21119);
 insert into booking_items values(b,'pending_payment');
 p:=record_rental_stripe_payment(t,b,null,j,null,'acct','pi','cs','ch',10560,336,0,10224,'usd','card',now(),'deposit','key');
 if (select amount_paid_cents from bookings where id=b)<>10560 then raise exception 'trigger did not apply'; end if;
 perform confirm_legacy_rental_booking(t,b,'{"amount_paid_cents":10560,"balance_due_cents":10559,"deposit_cents":10560,"stripe_checkout_session_id":"cs"}');
 if (select status from bookings where id=b)<>'confirmed' or (select balance_due_cents from bookings where id=b)<>10559 then raise exception 'confirmation failed'; end if;
 if record_rental_stripe_payment(t,b,null,j,null,'acct','pi','cs','ch',10560,336,0,10224,'usd','card',now(),'deposit','key')<>p then raise exception 'replay changed identity'; end if;
 perform confirm_legacy_rental_booking(t,b,'{"amount_paid_cents":10560,"balance_due_cents":10559,"stripe_checkout_session_id":"cs"}');
 if (select count(*) from payments)<>1 or (select amount_paid_cents from bookings where id=b)<>10560 then raise exception 'replay double counted'; end if;
 begin
  perform record_rental_stripe_payment(t,b,null,j,null,'acct','pi','cs','ch',10560,0,0,10560,'usd','card',now(),'deposit','key');
  raise exception 'conflicting fees accepted';
 exception when invalid_parameter_value then null; end;
 begin
  perform record_rental_stripe_payment('00000000-0000-4000-8000-000000000099',b,null,j,null,'acct','pi','cs','ch',10560,336,0,10224,'usd','card',now(),'deposit','key');
  raise exception 'cross tenant accepted';
 exception when no_data_found then null; end;
end $$;
