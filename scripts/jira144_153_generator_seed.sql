-- Synthetic records for an empty disposable Supabase database only.
\set ON_ERROR_STOP on
insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('12600000-0000-0000-0000-000000000011','authenticated','authenticated','jira144-owner@example.test','x','{}','{}',now(),now()),
 ('12600000-0000-0000-0000-000000000013','authenticated','authenticated','jira144-other@example.test','x','{}','{}',now(),now());
insert into public.businesses(id,name,slug,business_model,owner_user_id)
values ('12600000-0000-0000-0000-000000000001','Generator Fixture','jira144-fixture','rentals','12600000-0000-0000-0000-000000000011'),
 ('12600000-0000-0000-0000-000000000002','Other Fixture','jira144-other','rentals','12600000-0000-0000-0000-000000000013');
insert into public.customers(id,business_id,first_name,last_name,email,phone,created_by)
values ('12600000-0000-0000-0000-000000000041','12600000-0000-0000-0000-000000000001','Jira','Customer','jira144-customer@example.test','555-0126','12600000-0000-0000-0000-000000000011');
insert into public.bookings(id,business_id,customer_id,status,rental_date,first_name,last_name,email,phone,
 address,city,zip_code,event_start_time,event_end_time,agreement_accepted_at,rental_starts_at,rental_ends_at,
 delivery_address,delivery_city,delivery_state,delivery_zip,subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents)
values ('12600000-0000-0000-0000-000000000071','12600000-0000-0000-0000-000000000001',
 '12600000-0000-0000-0000-000000000041','confirmed','2099-12-30','Jira','Customer','jira144-customer@example.test',
 '555-0126','126 Test Way','Mesa','85201','08:00','12:00',now(),'2099-12-30 08:00+00','2099-12-30 12:00+00',
 '126 Test Way','Mesa','AZ','85201',5000,0,5000,0,5000);
