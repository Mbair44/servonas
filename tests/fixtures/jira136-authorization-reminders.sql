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


select set_config('request.jwt.claim.sub',pg_temp.r('actor')::text,true);
do $$ declare a uuid; n integer; begin
 a:=request_booking_payment_authorization(pg_temp.r('business'),pg_temp.r('booking'),pg_temp.r('actor'),'reminder-fixture','cus_fixture','pm_fixture',repeat('b',64));
 update booking_payment_authorizations set created_at=now()-interval '25 hours' where id=a;
 if enqueue_booking_authorization_reminders(pg_temp.r('business'))<>0 then raise exception 'Unapproved reminder queued'; end if;
 perform save_booking_authorization_reminder_draft(pg_temp.r('business'),array['after_24_hours']);
 if enqueue_booking_authorization_reminders(pg_temp.r('business'))<>0 then raise exception 'Draft reminder queued'; end if;
 -- Explicit synthetic approval only, confined to this rolled-back fixture.
 update booking_authorization_reminder_settings set enabled=true,approved_at=now(),approved_by=pg_temp.r('actor') where business_id=pg_temp.r('business');
 n:=enqueue_booking_authorization_reminders(pg_temp.r('business'));
 if n<>1 or enqueue_booking_authorization_reminders(pg_temp.r('business'))<>0 then raise exception 'Reminder deduplication failed'; end if;
 update booking_payment_authorizations set status='revoked' where id=a;
 if exists(select 1 from booking_authorization_reminder_events where authorization_id=a and state='pending') then raise exception 'Revoked reminder remains pending'; end if;
 if enqueue_booking_authorization_reminders(pg_temp.r('business'))<>0 then raise exception 'Revoked reminder queued'; end if;
 perform save_booking_authorization_reminder_draft(pg_temp.r('business'),array['day_of_delivery']);
 if exists(select 1 from booking_authorization_reminder_settings where business_id=pg_temp.r('business') and enabled) then raise exception 'Draft retained approval'; end if;
end $$;
rollback;
