-- Disposable issue #99 fixture for the fully migrated production schema.
-- Only fixture-owned rows are removed/recreated; migrated tables are untouched.
begin;
\set tenant 'cb25acc0-3623-4c06-9041-89a88f4ad6ed'
\set other_tenant 'dd25acc0-3623-4c06-9041-89a88f4ad6ed'
\set booking '00000000-0000-0000-0000-000000000117'
\set other_booking '00000000-0000-0000-0000-000000000999'
\set guard_booking '00000000-0000-0000-0000-000000001117'
\set resolution_booking '00000000-0000-0000-0000-000000001217'
\set actor_user '00000000-0000-0000-0000-000000009917'
\set guard_job '00000000-0000-0000-0000-000000002117'
\set guard_invoice '00000000-0000-0000-0000-000000003117'
\set guard_payment '00000000-0000-0000-0000-000000004117'
\set customer '00000000-0000-0000-0000-000000000017'
\set other_customer '00000000-0000-0000-0000-000000000019'
\set job '00000000-0000-0000-0000-000000000217'
\set invoice '00000000-0000-0000-0000-000000000317'
\set final_payment '00000000-0000-0000-0000-000000000417'
\set final_allocation '00000000-0000-0000-0000-000000000517'
\set deposit_event '00000000-0000-0000-0000-000000000617'
\set final_event '00000000-0000-0000-0000-000000000618'
\set deposit_payment '00000000-0000-0000-0000-000000000717'
\set fee_cycle '00000000-0000-0000-0000-000000000817'
\set fee_reservation '00000000-0000-0000-0000-000000000917'
-- Migration rehearsal starts from a fresh disposable database. Do not delete
-- fixture rows: production audit history is immutable and protected cascades
-- must remain active.
insert into public.businesses(id,name,slug,business_model,enabled_modules)
values (:'tenant','Issue 99 Fixture','issue-99-fixture','rentals','["booking","payments","customers"]'::jsonb),
       (:'other_tenant','Issue 99 Other Tenant','issue-99-other','rentals','["booking","payments","customers"]'::jsonb)
on conflict (id) do nothing;
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,email_confirmed_at,created_at,updated_at)
values (:'actor_user','issue99-actor@example.test','{}'::jsonb,'{}'::jsonb,now(),now(),now())
on conflict (id) do nothing;
insert into public.business_members(business_id,user_id,role)
values (:'tenant',:'actor_user','owner') on conflict do nothing;
insert into public.business_payment_accounts(business_id,provider,provider_account_id,onboarding_status,charges_enabled,payouts_enabled)
values (:'tenant','stripe','acct_fixture_csb','complete',true,true), (:'other_tenant','stripe','acct_fixture_other','complete',true,true);
insert into public.customers(id,business_id,first_name,last_name,email,phone)
values (:'customer',:'tenant','Issue','Customer','issue99@example.test','4805550117'), (:'other_customer',:'other_tenant','Other','Tenant','issue99-other@example.test','4805550118');
insert into public.jobs(id,business_id,customer_id,title,status,starts_at,ends_at,subtotal,tax_amount,booking_source,payment_status)
values (:'job',:'tenant',:'customer','Issue 99 rental','confirmed','2035-11-22 17:00:00+00','2035-11-22 23:00:00+00',185.00,0,'website','partially_paid');
insert into public.jobs(id,business_id,customer_id,title,status,starts_at,ends_at,subtotal,tax_amount,booking_source,payment_status)
values (:'guard_job',:'tenant',:'customer','Issue 99 guard rental','confirmed','2035-11-24 17:00:00+00','2035-11-24 23:00:00+00',50.00,0,'website','paid');
insert into public.bookings(id,business_id,customer_id,job_id,rental_date,first_name,last_name,email,phone,address,city,zip_code,event_start_time,event_end_time,status,total_cents,subtotal_cents,tax_cents,discount_cents,amount_paid_cents,balance_due_cents,deposit_cents,refunded_cents,balance_charge_scheduled_for,conversion_method)
values (:'booking',:'tenant',:'customer',:'job','2035-11-22','Issue','Customer','issue99@example.test','4805550117','1 Test Way','Mesa','85201','09:00','17:00','confirmed',18500,18500,0,0,9250,9250,9250,0,'2035-11-20 12:00:00+00','online'),
       (:'other_booking',:'other_tenant',:'other_customer',null,'2035-11-23','Other','Tenant','issue99-other@example.test','4805550118','2 Other Way','Mesa','85202','09:00','17:00','confirmed',5000,5000,0,0,0,5000,0,0,'2035-11-21 12:00:00+00','online'),
       (:'guard_booking',:'tenant',:'customer',:'guard_job','2035-11-24','Issue','Customer','issue99@example.test','4805550117','3 Guard Way','Mesa','85201','09:00','17:00','confirmed',5000,5000,0,0,0,5000,0,0,'2035-11-23 12:00:00+00','online'),
       (:'resolution_booking',:'tenant',:'customer',null,'2035-11-25','Issue','Customer','issue99@example.test','4805550117','4 Resolution Way','Mesa','85201','09:00','17:00','confirmed',5000,5000,0,0,0,5000,0,0,'2035-11-24 12:00:00+00','online');
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,subtotal_cents,grand_total_cents,deposit_required_cents,amount_paid_cents,amount_refunded_cents,balance_due_cents,issue_date,paid_at)
values (:'guard_invoice',:'tenant','INV-ISSUE99-GUARD',:'customer',:'guard_job','paid','Issue 99 guard rental','USD',5000,5000,0,5000,0,0,'2035-11-24','2035-11-24 21:42:00+00');
insert into public.payments(id,business_id,customer_id,booking_id,invoice_id,job_id,provider,provider_account_id,provider_payment_id,provider_payment_intent_id,provider_charge_id,status,amount_cents,refunded_amount_cents,idempotency_key,currency,processing_fee_cents,platform_fee_cents,net_amount_cents,paid_at,payment_purpose)
values (:'guard_payment',:'tenant',:'customer',:'guard_booking',:'guard_invoice',:'guard_job','stripe','acct_fixture_csb','pi_issue99_guard','pi_issue99_guard','ch_issue99_guard','succeeded',5000,0,'issue99:guard','USD',0,0,5000,'2035-11-24 21:42:00+00','balance');
update public.bookings set amount_paid_cents=0,balance_due_cents=5000,status='confirmed',balance_charge_scheduled_for='2035-11-23 12:00:00+00' where id=:'guard_booking';
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,subtotal_cents,grand_total_cents,deposit_required_cents,amount_paid_cents,amount_refunded_cents,balance_due_cents,issue_date,paid_at)
values (:'invoice',:'tenant','INV-ISSUE99',:'customer',:'job','paid','Issue 99 rental','USD',18500,18500,9250,18500,0,0,'2035-11-22','2035-11-22 21:42:00+00');
insert into public.payments(id,business_id,customer_id,booking_id,invoice_id,job_id,provider,provider_account_id,provider_payment_id,provider_payment_intent_id,provider_charge_id,status,amount_cents,refunded_amount_cents,idempotency_key,currency,processing_fee_cents,platform_fee_cents,net_amount_cents,paid_at,payment_purpose)
values (:'final_payment',:'tenant',:'customer',:'booking',:'invoice',:'job','stripe','acct_fixture_csb','pi_3UjjspF1apbWeAN213GiYCWG','pi_3UjjspF1apbWeAN213GiYCWG','ch_3UjjspF1apbWeAN213w8cNJx','succeeded',9250,0,'issue99:reservation117:final','USD',298,0,8952,'2035-11-22 21:42:00+00','balance');
-- The production trigger observes the historical final payment; restore the
-- pre-repair aggregate so the canonical deposit RPC is the only recovery step.
update public.bookings set amount_paid_cents=9250,balance_due_cents=9250,status='confirmed',balance_charge_scheduled_for='2035-11-20 12:00:00+00' where id=:'booking';
insert into public.platform_fee_cycles(id,business_id,cycle_starts_at,cycle_ends_at)
values (:'fee_cycle',:'tenant','2035-11-01 00:00:00+00','2035-12-01 00:00:00+00');
insert into public.platform_fee_reservations(id,business_id,cycle_id,idempotency_key,eligible_amount_cents,reserved_fee_cents,state,expires_at)
values (:'fee_reservation',:'tenant',:'fee_cycle','issue99:reservation117:platform-fee',9250,0,'captured','2035-12-01 00:00:00+00');
insert into public.platform_payment_allocations(id,business_id,reservation_id,payment_key,charged_amount_cents,eligible_amount_cents,eligible_charge_cents,eligible_tax_cents,tax_split_status,tips_cents,refundable_security_deposit_cents,overpayment_cents,currency,allocation_version,payment_flow,allocation_reason,provider_payment_intent_id,provider_charge_id)
values (:'final_allocation',:'tenant',:'fee_reservation','final-payment',9250,9250,null,null,'unavailable',0,0,0,'USD',1,'rental','fixture','pi_3UjjspF1apbWeAN213GiYCWG','ch_3UjjspF1apbWeAN213w8cNJx');
insert into public.payment_webhook_events(id,provider,provider_event_id,provider_account_id,event_type,processing_status,payload_hash,safe_metadata,processed_at)
values (:'deposit_event','stripe','evt_issue99_deposit','acct_fixture_csb','payment_intent.succeeded','processed','issue99-deposit-hash','{"payment_intent_id":"pi_3UeiW9F1apbWeAN21Gh1tJBB","amount_cents":9250,"processing_fee_cents":298,"application_fee_cents":0,"refunded_amount_cents":0}'::jsonb,now()),
       (:'final_event','stripe','evt_issue99_final','acct_fixture_csb','payment_intent.succeeded','processed','issue99-final-hash','{"payment_intent_id":"pi_3UjjspF1apbWeAN213GiYCWG","amount_cents":9250,"processing_fee_cents":298,"application_fee_cents":0,"refunded_amount_cents":0}'::jsonb,now());
commit;
