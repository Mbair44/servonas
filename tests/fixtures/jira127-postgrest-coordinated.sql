-- Disposable local PostgREST fixture only. Commit intentionally for HTTP requests.
\set ON_ERROR_STOP on
\if :{?servonas_disposable}
\else
\echo 'Explicit servonas_disposable psql variable required'
\quit 3
\endif
do $$ begin
 if inet_server_addr() is null or not (inet_server_addr() <<= inet '127.0.0.0/8' or inet_server_addr()=inet '::1') then
  raise exception 'Loopback PostgreSQL required';
 end if;
end $$;
begin;
set local search_path=public,extensions;
set local request.jwt.claim.role='service_role';
create function pg_temp.r(text) returns uuid language sql immutable as $$select md5('jira127-full-collection:'||$1)::uuid$$;
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values(pg_temp.r('actor'),'j127-full-fixture@example.test','{}','{}',now(),now());
insert into businesses(id,name,slug,business_model,enabled_modules)
 values(pg_temp.r('business'),'Reauthorization fixture','j127-full-fixture','rentals','["booking","payments","customers"]');
insert into business_members(business_id,user_id,role) values(pg_temp.r('business'),pg_temp.r('actor'),'owner');
insert into booking_settings(business_id,public_slug,timezone,buffer_minutes)
 values(pg_temp.r('business'),'j127-full-fixture','America/Phoenix',60);
insert into customers(id,business_id,first_name,last_name,email)
 values(pg_temp.r('customer'),pg_temp.r('business'),'Test','Customer','j127-full-fixture@example.test');
insert into jobs(id,business_id,customer_id,title,status,starts_at,ends_at,subtotal,tax_amount,booking_source,payment_status)
 values(pg_temp.r('job'),pg_temp.r('business'),pg_temp.r('customer'),'Synthetic rental','scheduled',now()+interval '120 days',now()+interval '121 days',100,0,'website','partially_paid');
insert into bookings(id,business_id,customer_id,job_id,rental_date,first_name,last_name,email,phone,address,city,zip_code,
 status,event_start_time,event_end_time,rental_starts_at,rental_ends_at,subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents,
 stripe_customer_id,stripe_payment_method_id)
 values(pg_temp.r('booking'),pg_temp.r('business'),pg_temp.r('customer'),pg_temp.r('job'),current_date+120,'Test','Customer',
 'j127-full-fixture@example.test','4805550101','1 Test Way','Gilbert','85234','confirmed','00:00','23:59',now()+interval '120 days',now()+interval '121 days',
 10776,0,10776,2085,8691,'cus_fixture','pm_fixture');
insert into payments(business_id,booking_id,job_id,provider,provider_account_id,provider_payment_intent_id,status,amount_cents,
 refunded_amount_cents,currency,idempotency_key,net_amount_cents,paid_at)
 values(pg_temp.r('business'),pg_temp.r('booking'),pg_temp.r('job'),'stripe','acct_fixture','pi_j127_full_fixture','succeeded',2085,0,'USD','j127-full-fixture-payment',2085,now());
update bookings set total_cents=10776,amount_paid_cents=2085,balance_due_cents=8691,
 stripe_customer_id='cus_fixture',stripe_payment_method_id='pm_fixture' where id=pg_temp.r('booking');


insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values(pg_temp.r('collector'),'collector-fixture@example.test','{}','{}',now(),now());
insert into business_members(business_id,user_id,role) values(pg_temp.r('business'),pg_temp.r('collector'),'staff');
select set_config('request.jwt.claim.sub',pg_temp.r('actor')::text,true);
insert into technician_profiles(id,business_id,member_user_id,employee_id,display_name,is_active,is_technician,can_be_assigned_jobs)
 select pg_temp.r('tech'),business_id,auth_user_id,id,'Synthetic collector',true,true,true from employees
 where business_id=pg_temp.r('business') and auth_user_id=pg_temp.r('collector');
select set_job_primary_technician(pg_temp.r('job'),pg_temp.r('tech'));
select set_employee_collection_permission(pg_temp.r('business'),id,true) from employees
 where business_id=pg_temp.r('business') and auth_user_id=pg_temp.r('collector');
insert into invoices(business_id,invoice_number,customer_id,job_id,status,title,currency,grand_total_cents,
 amount_paid_cents,balance_due_cents,allow_partial_payments,minimum_partial_payment_cents,created_by,updated_by)
 values(pg_temp.r('business'),'SYNTHETIC-COLLECT',pg_temp.r('customer'),pg_temp.r('job'),'partially_paid','Synthetic','USD',
 10776,2085,8691,true,100,pg_temp.r('actor'),pg_temp.r('actor'));

insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values(pg_temp.r('manager'),'manager-fixture@example.test','{}','{}',now(),now()),
 (pg_temp.r('outsider'),'outsider-fixture@example.test','{}','{}',now(),now());
insert into business_members(business_id,user_id,role) values(pg_temp.r('business'),pg_temp.r('manager'),'manager');
insert into businesses(id,name,slug,business_model,enabled_modules)
 values(pg_temp.r('other-business'),'Other synthetic business','j127-other-fixture','rentals','["booking","payments"]');
insert into business_members(business_id,user_id,role) values(pg_temp.r('other-business'),pg_temp.r('outsider'),'owner');
insert into customers(id,business_id,first_name,last_name,email)
 values(pg_temp.r('other-customer'),pg_temp.r('other-business'),'Other','Customer','other-fixture@example.test');
insert into bookings(id,business_id,customer_id,rental_date,first_name,last_name,email,phone,address,city,zip_code,
 status,event_start_time,event_end_time,subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents)
 values(pg_temp.r('other-booking'),pg_temp.r('other-business'),pg_temp.r('other-customer'),current_date+121,
 'Other','Customer','other-fixture@example.test','4805550102','2 Test Way','Gilbert','85234',
 'confirmed','00:00','23:59',25000,0,25000,0,25000);
-- The native test schema uses local auth stubs. PostgREST supplies JSON claims.
create or replace function auth.uid() returns uuid language sql stable as $$
 select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role',
 nullif(current_setting('request.jwt.claim.role',true),''),current_user::text)
$$;
commit;
