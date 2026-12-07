create extension if not exists pgcrypto;
drop table if exists booking_change_audit, billing_audit_events, invoice_events,
  platform_payment_allocations, payment_attempts, payment_webhook_events,
  payment_refunds, payments, invoices, jobs, bookings,
  business_payment_accounts, businesses cascade;
create table businesses(id uuid primary key,name text);
create table business_payment_accounts(
  business_id uuid references businesses(id),
  provider text,
  provider_account_id text
);
create table bookings(
  id uuid primary key, business_id uuid, booking_number integer,
  stripe_payment_intent_id text, job_id uuid, status text,
  total_cents integer, amount_paid_cents integer, balance_due_cents integer,
  deposit_cents integer, refunded_cents integer,
  balance_charge_scheduled_for timestamptz,
  final_payment_authorized_at timestamptz,
  final_payment_authorization_source text,
  final_payment_authorization_version text
);
create table jobs(id uuid primary key,business_id uuid,booking_id uuid);
create table invoices(
  id uuid primary key,business_id uuid,booking_id uuid,job_id uuid,
  status text,amount_paid_cents integer,balance_due_cents integer,
  grand_total_cents integer
);
create table payments(
  id uuid primary key,business_id uuid,booking_id uuid,invoice_id uuid,
  job_id uuid,provider text,provider_account_id text,
  provider_payment_intent_id text,provider_charge_id text,
  status text,amount_cents integer,refunded_amount_cents integer,
  paid_at timestamptz,created_at timestamptz
);
create table payment_attempts(id uuid,provider_payment_intent_id text);
create table payment_webhook_events(
  id uuid,provider text,provider_account_id text,event_type text,
  processing_status text,safe_metadata jsonb
);
create table platform_payment_allocations(
  id uuid,business_id uuid,reservation_id uuid,payment_key text,
  charged_amount_cents integer,eligible_amount_cents integer,eligible_charge_cents integer,
  eligible_tax_cents integer,tax_split_status text,tips_cents integer,
  refundable_security_deposit_cents integer,overpayment_cents integer,currency char(3),
  allocation_version integer,payment_flow text,allocation_reason text,
  provider_checkout_session_id text,provider_payment_intent_id text,provider_charge_id text,created_at timestamptz,
  unique(business_id,payment_key)
);
create table invoice_events(id uuid,invoice_id uuid);
create table booking_change_audit(
  id uuid,booking_id uuid,business_id uuid,change_source text,change_type text,
  payment_reference text,new_values jsonb,old_values jsonb,
  resulting_total_cents integer,resulting_balance_due_cents integer
);
create table billing_audit_events(
  id uuid,payment_id uuid,metadata jsonb
);
create table payment_refunds(
  id uuid,business_id uuid,payment_id uuid,amount_cents integer,status text
);
alter table payments
  add column if not exists idempotency_key text,
  add column if not exists currency char(3) default 'USD',
  add column if not exists processing_fee_cents bigint default 0,
  add column if not exists platform_fee_cents bigint default 0,
  add column if not exists net_amount_cents bigint default 0,
  add column if not exists paid_at timestamptz;
create unique index payments_fixture_idempotency_key
  on payments(business_id,idempotency_key) where idempotency_key is not null;
create unique index payments_fixture_provider_intent
  on payments(provider,provider_account_id,provider_payment_intent_id)
  where provider_payment_intent_id is not null;

insert into businesses values
('cb25acc0-3623-4c06-9041-89a88f4ad6ed','Copper State Bounce');
insert into businesses values
('dd25acc0-3623-4c06-9041-89a88f4ad6ed','Other Tenant');
insert into business_payment_accounts values
('cb25acc0-3623-4c06-9041-89a88f4ad6ed','stripe','acct_fixture_csb');
insert into business_payment_accounts values
('dd25acc0-3623-4c06-9041-89a88f4ad6ed','stripe','acct_fixture_other');

insert into bookings values
('00000000-0000-0000-0000-000000000117',
 'cb25acc0-3623-4c06-9041-89a88f4ad6ed',117,null,
 '00000000-0000-0000-0000-000000000217','confirmed',
 18500,9250,9250,9250,0,'2026-12-08 12:00:00+00',null,null,null);
insert into bookings values
('00000000-0000-0000-0000-000000000999',
 'dd25acc0-3623-4c06-9041-89a88f4ad6ed',999,null,null,'confirmed',5000,0,5000,0,0,
 '2026-12-09 12:00:00+00',null,null,null);
insert into jobs values
('00000000-0000-0000-0000-000000000217',
 'cb25acc0-3623-4c06-9041-89a88f4ad6ed',
 '00000000-0000-0000-0000-000000000117');
insert into invoices values
('00000000-0000-0000-0000-000000000317',
 'cb25acc0-3623-4c06-9041-89a88f4ad6ed',
 null,'00000000-0000-0000-0000-000000000217',
 'paid',18500,0,18500);
insert into payments values
('00000000-0000-0000-0000-000000000417',
 'cb25acc0-3623-4c06-9041-89a88f4ad6ed',null,
 '00000000-0000-0000-0000-000000000317',
 '00000000-0000-0000-0000-000000000217','stripe','acct_fixture_csb',
 'pi_3UjjspF1apbWeAN213GiYCWG','ch_3UjjspF1apbWeAN213w8cNJx',
 'succeeded',9250,0,now(),now());
insert into platform_payment_allocations values
('00000000-0000-0000-0000-000000000517',
 'cb25acc0-3623-4c06-9041-89a88f4ad6ed',
 '00000000-0000-0000-0000-000000000117','final-payment',9250,9250,9250,0,
 'not_applicable',0,0,0,'USD',1,'rental','fixture',null,
 'pi_3UjjspF1apbWeAN213GiYCWG','ch_3UjjspF1apbWeAN213w8cNJx',now());
insert into payment_webhook_events values
('00000000-0000-0000-0000-000000000617','stripe','acct_fixture_csb',
 'payment_intent.succeeded','processed',
 '{"payment_intent_id":"pi_3UeiW9F1apbWeAN21Gh1tJBB","amount_cents":9250,"processing_fee_cents":298,"application_fee_cents":0,"refunded_amount_cents":0}');
insert into payment_webhook_events values
('00000000-0000-0000-0000-000000000618','stripe','acct_fixture_csb',
 'payment_intent.succeeded','processed',
 '{"payment_intent_id":"pi_3UjjspF1apbWeAN213GiYCWG","amount_cents":9250,"processing_fee_cents":298,"application_fee_cents":0,"refunded_amount_cents":0}');
