\set ON_ERROR_STOP on
begin;
set local search_path=public,extensions;
set local request.jwt.claim.role='service_role';
create function pg_temp.r(text) returns uuid language sql immutable as $$select md5('jira136-reauth:'||$1)::uuid$$;
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values(pg_temp.r('actor'),'reauth-fixture@example.test','{}','{}',now(),now());
insert into businesses(id,name,slug,business_model,enabled_modules)
 values(pg_temp.r('business'),'Reauthorization fixture','reauth-fixture','rentals','["booking","payments","customers"]');
insert into business_members(business_id,user_id,role) values(pg_temp.r('business'),pg_temp.r('actor'),'owner');
insert into booking_settings(business_id,public_slug,timezone,buffer_minutes)
 values(pg_temp.r('business'),'reauth-fixture','America/Phoenix',60);
insert into customers(id,business_id,first_name,last_name,email)
 values(pg_temp.r('customer'),pg_temp.r('business'),'Test','Customer','reauth-fixture@example.test');
insert into jobs(id,business_id,customer_id,title,status,starts_at,ends_at,subtotal,tax_amount,booking_source,payment_status)
 values(pg_temp.r('job'),pg_temp.r('business'),pg_temp.r('customer'),'Synthetic rental','scheduled',now()+interval '2 days',now()+interval '3 days',100,0,'website','partially_paid');
insert into bookings(id,business_id,customer_id,job_id,rental_date,first_name,last_name,email,phone,address,city,zip_code,
 status,event_start_time,event_end_time,rental_starts_at,rental_ends_at,subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents,
 stripe_customer_id,stripe_payment_method_id)
 values(pg_temp.r('booking'),pg_temp.r('business'),pg_temp.r('customer'),pg_temp.r('job'),current_date+2,'Test','Customer',
 'reauth-fixture@example.test','4805550101','1 Test Way','Gilbert','85234','confirmed','00:00','23:59',now()+interval '2 days',now()+interval '3 days',
 10776,0,10776,2085,8691,'cus_fixture','pm_fixture');
insert into payments(business_id,booking_id,job_id,provider,provider_account_id,provider_payment_intent_id,status,amount_cents,
 refunded_amount_cents,currency,idempotency_key,net_amount_cents,paid_at)
 values(pg_temp.r('business'),pg_temp.r('booking'),pg_temp.r('job'),'stripe','acct_fixture','pi_reauth_fixture','succeeded',2085,0,'USD','reauth-fixture-payment',2085,now());
update bookings set total_cents=10776,amount_paid_cents=2085,balance_due_cents=8691,
 stripe_customer_id='cus_fixture',stripe_payment_method_id='pm_fixture' where id=pg_temp.r('booking');
\if :{?race_setup}
commit;
\quit
\endif
do $$
declare a uuid; again uuid; rejected boolean; rev timestamptz;
begin
 begin
  perform request_booking_payment_authorization(pg_temp.r('business'),pg_temp.r('booking'),pg_temp.r('intruder'),'invalid-key','cus_fixture','pm_fixture',repeat('b',64));
  raise exception 'Unauthorized request accepted';
 exception when insufficient_privilege then null; end;
 a:=request_booking_payment_authorization(pg_temp.r('business'),pg_temp.r('booking'),pg_temp.r('actor'),'fixture-request','cus_fixture','pm_fixture',repeat('a',64));
 again:=request_booking_payment_authorization(pg_temp.r('business'),pg_temp.r('booking'),pg_temp.r('actor'),'fixture-request','cus_fixture','pm_fixture',repeat('c',64));
 if a<>again or (select count(*) from booking_payment_authorizations where booking_id=pg_temp.r('booking'))<>1
  or (select final_payment_authorized_at is not null from bookings where id=pg_temp.r('booking'))
 then raise exception 'Request was not idempotent or enabled payment'; end if;
 begin
  perform request_booking_payment_authorization(pg_temp.r('business'),pg_temp.r('booking'),pg_temp.r('actor'),'second-request','cus_fixture','pm_fixture',repeat('d',64));
  raise exception 'Concurrent unresolved delivery accepted';
 exception when object_not_in_prerequisite_state then null; end;
 update booking_payment_request_deliveries set status='sent' where booking_id=pg_temp.r('booking') and request_key='fixture-request';
 begin
  perform confirm_booking_payment_authorization(pg_temp.r('business'),pg_temp.r('booking'),a,'cus_fixture','pm_other','seti_fixture');
  raise exception 'Wrong card accepted';
 exception when serialization_failure then null; end;
 begin
  perform confirm_booking_payment_authorization(pg_temp.r('business'),pg_temp.r('booking'),a,'cus_fixture','pm_new','seti_new',true);
  if (select stripe_payment_method_id from bookings where id=pg_temp.r('booking'))<>'pm_new' then
   raise exception 'Explicit replacement card not recorded'; end if;
  raise exception 'Rollback replacement test' using errcode='P1234';
 exception when sqlstate 'P1234' then null; end;
 perform confirm_booking_payment_authorization(pg_temp.r('business'),pg_temp.r('booking'),a,'cus_fixture','pm_fixture','seti_fixture');
 perform confirm_booking_payment_authorization(pg_temp.r('business'),pg_temp.r('booking'),a,'cus_fixture','pm_fixture','seti_fixture');
 if (select count(*) from payments where booking_id=pg_temp.r('booking'))<>1
  or (select balance_due_cents from bookings where id=pg_temp.r('booking'))<>8691
  or not exists(select 1 from booking_payment_authorizations where id=a and status='authorized' and amount_cents=8691)
 then raise exception 'Authorization changed ledger or amount'; end if;
end $$;
create temporary table reauth_guard_test(business_id uuid,job_id uuid,status text,payment_id uuid,invoice_id uuid,provider_account_id text);
create trigger test_guard before insert or update of status on reauth_guard_test
 for each row execute function public.guard_jira136_authorized_collection();
-- Fixture statements share one transaction and therefore one now(). Give the
-- initial revision a distinct value to exercise the completion trigger.
set local session_replication_role=replica;
update bookings set updated_at=now()-interval '1 hour' where id=pg_temp.r('booking');
update booking_payment_authorizations set booking_revision=(select updated_at from bookings where id=pg_temp.r('booking'))
 where booking_id=pg_temp.r('booking');
set local session_replication_role=origin;
do $$
declare invoice_id uuid; op uuid; payment_id uuid;
begin
 begin
  insert into reauth_guard_test(business_id,job_id,status) values(pg_temp.r('business'),pg_temp.r('job'),'ready');
  raise exception 'Early collection accepted';
 exception when object_not_in_prerequisite_state then null; end;
 -- A financial change combined with completion must not carry consent forward.
 begin
  update jobs set status='completed' where id=pg_temp.r('job');
  update bookings set status='completed',total_cents=10777,balance_due_cents=8692 where id=pg_temp.r('booking');
  if exists(select 1 from booking_payment_authorizations a join bookings b on b.id=a.booking_id
   where b.id=pg_temp.r('booking') and a.status='authorized' and a.booking_revision=b.updated_at) then
   raise exception 'Changed financial state retained consent'; end if;
  raise exception 'Rollback changed completion' using errcode='P1234';
 exception when sqlstate 'P1234' then null; end;
 update bookings set balance_due_cents=8600 where id=pg_temp.r('booking');
 begin
  insert into reauth_guard_test(business_id,job_id,status) values(pg_temp.r('business'),pg_temp.r('job'),'ready');
  raise exception 'Stale collection accepted';
 exception when object_not_in_prerequisite_state then null; end;
 -- Simulate the clock reaching the agreed date without contacting Stripe.
 update bookings set balance_due_cents=8691,balance_charge_scheduled_for=now()-interval '1 minute'
  where id=pg_temp.r('booking');
 update booking_payment_authorizations set charge_at=(select balance_charge_scheduled_for from bookings where id=pg_temp.r('booking')),
  booking_revision=(select updated_at from bookings where id=pg_temp.r('booking')) where booking_id=pg_temp.r('booking');
 -- Exercise the real canonical claim and trigger without contacting Stripe.
 -- Roll back its synthetic invoice and pending ledger attempt in a subtransaction.
 begin
  perform set_config('session_replication_role','replica',true);
  update bookings set updated_at=now()-interval '1 hour' where id=pg_temp.r('booking');
  update booking_payment_authorizations set booking_revision=(select updated_at from bookings where id=pg_temp.r('booking'))
   where booking_id=pg_temp.r('booking');
  perform set_config('session_replication_role','origin',true);
  update jobs set status='completed' where id=pg_temp.r('job');
  update bookings set status='completed' where id=pg_temp.r('booking');
  if not exists(select 1 from booking_payment_authorizations a join bookings b on b.id=a.booking_id
   where b.id=pg_temp.r('booking') and a.status='authorized' and a.booking_revision=b.updated_at) then
   raise exception 'Completion did not preserve unchanged consent'; end if;
  insert into business_payment_accounts(business_id,provider_account_id,charges_enabled)
   values(pg_temp.r('business'),'acct_fixture',true);
  select x.invoice_id into invoice_id from create_completed_job_invoice(pg_temp.r('job')) x;
  -- Match recurringBilling's canonical draft invoice reconciliation.
  update invoices set grand_total_cents=10776,amount_paid_cents=2085,balance_due_cents=8691 where id=invoice_id;
  select x.operation_id,x.payment_id into op,payment_id from claim_completed_job_payment_operation(
   pg_temp.r('business'),pg_temp.r('job'),invoice_id,'acct_fixture','completion_balance_v1',pg_temp.r('customer'),null,8691,'USD') x;
  update completed_job_payment_operations set status='provider_pending' where id=op;
  if not exists(select 1 from payments p where p.id=payment_id and p.amount_cents=8691 and p.status='pending') then
   raise exception 'Canonical claim amount mismatch'; end if;
  raise exception 'Rollback synthetic claim' using errcode='P1234';
 exception when sqlstate 'P1234' then null; end;
 perform defer_booking_payment_authorization(pg_temp.r('business'),pg_temp.r('booking'),pg_temp.r('actor'));
 begin
  insert into reauth_guard_test(business_id,job_id,status) values(pg_temp.r('business'),pg_temp.r('job'),'ready');
  raise exception 'Revoked authorization accepted';
 exception when object_not_in_prerequisite_state then null; end;
 insert into booking_payment_request_deliveries(business_id,booking_id,request_key,status)
  values(pg_temp.r('business'),pg_temp.r('booking'),'delivery-key','sending');
 begin
  insert into booking_payment_request_deliveries(business_id,booking_id,request_key,status)
   values(pg_temp.r('business'),pg_temp.r('booking'),'delivery-key','sending');
  raise exception 'Duplicate notification accepted';
 exception when unique_violation then null; end;
end $$;
rollback;
