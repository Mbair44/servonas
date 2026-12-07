-- Disposable issue #99 fixture for the fully migrated production schema.
-- Only fixture-owned rows are removed/recreated; migrated tables are untouched.
begin;
\set tenant '''cb25acc0-3623-4c06-9041-89a88f4ad6ed'''
\set other_tenant '''dd25acc0-3623-4c06-9041-89a88f4ad6ed'''
\set booking '''00000000-0000-0000-0000-000000000117'''
\set other_booking '''00000000-0000-0000-0000-000000000999'''
\set customer '''00000000-0000-0000-0000-000000000017'''
\set other_customer '''00000000-0000-0000-0000-000000000019'''
\set job '''00000000-0000-0000-0000-000000000217'''
\set invoice '''00000000-0000-0000-0000-000000000317'''
\set final_payment '''00000000-0000-0000-0000-000000000417'''
\set final_allocation '''00000000-0000-0000-0000-000000000517'''
\set deposit_event '''00000000-0000-0000-0000-000000000617'''
\set final_event '''00000000-0000-0000-0000-000000000618'''
\set deposit_payment '''00000000-0000-0000-0000-000000000717'''
delete from public.booking_change_audit where booking_id in (:'booking', :'other_booking');
delete from public.platform_payment_allocations where id=:'final_allocation';
delete from public.payment_webhook_events where id in (:'deposit_event', :'final_event');
delete from public.payments where id in (:'deposit_payment', :'final_payment');
delete from public.invoice_events where invoice_id=:'invoice';
delete from public.invoices where id=:'invoice';
delete from public.jobs where id=:'job';
delete from public.bookings where id in (:'booking', :'other_booking');
delete from public.customers where id in (:'customer', :'other_customer');
delete from public.business_payment_accounts where business_id in (:'tenant', :'other_tenant');
delete from public.businesses where id in (:'tenant', :'other_tenant');
insert into public.businesses(id,name,slug,business_model,enabled_modules)
values (:'tenant','Issue 99 Fixture','issue-99-fixture','rentals','["booking","payments","customers"]'::jsonb),
       (:'other_tenant','Issue 99 Other Tenant','issue-99-other','rentals','["booking","payments","customers"]'::jsonb);
insert into public.business_payment_accounts(business_id,provider,provider_account_id,onboarding_status,charges_enabled,payouts_enabled)
values (:'tenant','stripe','acct_fixture_csb','complete',true,true), (:'other_tenant','stripe','acct_fixture_other','complete',true,true);
insert into public.customers(id,business_id,first_name,last_name,email,phone)
values (:'customer',:'tenant','Issue','Customer','issue99@example.test','4805550117'), (:'other_customer',:'other_tenant','Other','Tenant','issue99-other@example.test','4805550118');
insert into public.jobs(id,business_id,customer_id,title,status,starts_at,ends_at,subtotal,tax_amount,booking_source,payment_status)
values (:'job',:'tenant',:'customer','Issue 99 rental','confirmed','2035-11-22 17:00:00+00','2035-11-22 23:00:00+00',185.00,0,'website','partially_paid');
insert into public.bookings(id,business_id,customer_id,job_id,rental_date,first_name,last_name,email,phone,address,city,zip_code,event_start_time,event_end_time,status,total_cents,subtotal_cents,tax_cents,discount_cents,amount_paid_cents,balance_due_cents,deposit_cents,refunded_cents,balance_charge_scheduled_for,conversion_method)
values (:'booking',:'tenant',:'customer',:'job','2035-11-22','Issue','Customer','issue99@example.test','4805550117','1 Test Way','Mesa','85201','09:00','17:00','confirmed',18500,18500,0,0,9250,9250,9250,0,'2035-11-20 12:00:00+00','online'),
       (:'other_booking',:'other_tenant',:'other_customer',null,'2035-11-23','Other','Tenant','issue99-other@example.test','4805550118','2 Other Way','Mesa','85202','09:00','17:00','confirmed',5000,5000,0,0,0,5000,0,0,'2035-11-21 12:00:00+00','online');
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,subtotal_cents,grand_total_cents,deposit_required_cents,amount_paid_cents,amount_refunded_cents,balance_due_cents,issue_date,paid_at)
values (:'invoice',:'tenant','INV-ISSUE99',:'customer',:'job','paid','Issue 99 rental','USD',18500,18500,9250,18500,0,0,'2035-11-22','2035-11-22 21:42:00+00');
insert into public.payments(id,business_id,customer_id,booking_id,invoice_id,job_id,provider,provider_account_id,provider_payment_id,provider_payment_intent_id,provider_charge_id,status,amount_cents,refunded_amount_cents,idempotency_key,currency,processing_fee_cents,platform_fee_cents,net_amount_cents,paid_at,payment_purpose)
values (:'final_payment',:'tenant',:'customer',:'booking',:'invoice',:'job','stripe','acct_fixture_csb','pi_3UjjspF1apbWeAN213GiYCWG','pi_3UjjspF1apbWeAN213GiYCWG','ch_3UjjspF1apbWeAN213w8cNJx','succeeded',9250,0,'issue99:reservation117:final','USD',298,0,8952,'2035-11-22 21:42:00+00','balance');
-- The production trigger observes the historical final payment; restore the
-- pre-repair aggregate so the canonical deposit RPC is the only recovery step.
update public.bookings set amount_paid_cents=9250,balance_due_cents=9250,status='confirmed',balance_charge_scheduled_for='2035-11-20 12:00:00+00' where id=:'booking';
insert into public.platform_payment_allocations(id,business_id,reservation_id,payment_key,charged_amount_cents,eligible_amount_cents,eligible_charge_cents,eligible_tax_cents,tax_split_status,tips_cents,refundable_security_deposit_cents,overpayment_cents,currency,allocation_version,payment_flow,allocation_reason,provider_payment_intent_id,provider_charge_id)
values (:'final_allocation',:'tenant',:'booking','final-payment',9250,9250,9250,0,'not_applicable',0,0,0,'USD',1,'rental','fixture','pi_3UjjspF1apbWeAN213GiYCWG','ch_3UjjspF1apbWeAN213w8cNJx');
insert into public.payment_webhook_events(id,provider,provider_event_id,provider_account_id,event_type,processing_status,payload_hash,safe_metadata,processed_at)
values (:'deposit_event','stripe','evt_issue99_deposit','acct_fixture_csb','payment_intent.succeeded','processed','issue99-deposit-hash','{"payment_intent_id":"pi_3UeiW9F1apbWeAN21Gh1tJBB","amount_cents":9250,"processing_fee_cents":298,"application_fee_cents":0,"refunded_amount_cents":0}'::jsonb,now()),
       (:'final_event','stripe','evt_issue99_final','acct_fixture_csb','payment_intent.succeeded','processed','issue99-final-hash','{"payment_intent_id":"pi_3UjjspF1apbWeAN213GiYCWG","amount_cents":9250,"processing_fee_cents":298,"application_fee_cents":0,"refunded_amount_cents":0}'::jsonb,now());
commit;
