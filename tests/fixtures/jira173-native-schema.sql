-- Local-only subset of the production schema for native transaction tests.
create table businesses(id uuid primary key,name text,timezone text);
create table customers(id uuid primary key,business_id uuid,first_name text,last_name text,phone text);
create table inventory_items(id uuid primary key,business_id uuid,name text);
create table booking_bundle_selections(business_id uuid,booking_id uuid,bundle_snapshot jsonb);
create table jobs(id uuid primary key,business_id uuid,customer_id uuid,status text,payment_status text,
 is_deleted boolean default false,title text,starts_at timestamptz,total_amount numeric);
create table bookings(
 id uuid primary key,business_id uuid not null,booking_number bigint,customer_id uuid,job_id uuid,status text,
 total_cents bigint,deposit_cents bigint,amount_paid_cents bigint,balance_due_cents bigint,
 balance_charge_scheduled_for timestamptz,updated_at timestamptz,paid_at timestamptz,
 stripe_checkout_session_id text,stripe_payment_intent_id text,agreement_accepted_at timestamptz,
 payment_reconciliation_status text default 'clear',discount_cents bigint,discount_id uuid,discount_code text,discount_name text,
 stripe_promotion_code_id text,stripe_coupon_id text,rental_starts_at timestamptz,rental_ends_at timestamptz,
 delivery_address text,delivery_city text,delivery_state text,delivery_zip text,
 final_payment_authorized_at timestamptz,stripe_customer_id text,stripe_payment_method_id text,tax_snapshot jsonb,
 unique(business_id,id)
);
create table invoices(id uuid primary key,job_id uuid);
create table booking_items(id uuid default gen_random_uuid(),booking_id uuid,status text,rental_date date,
 item_name_snapshot text,quantity integer,inventory_item_id uuid);
create table payments(
 id uuid primary key default gen_random_uuid(),business_id uuid,customer_id uuid,booking_id uuid,job_id uuid,invoice_id uuid,
 provider text,provider_account_id text,provider_payment_intent_id text,provider_checkout_session_id text,provider_charge_id text,
 amount_cents bigint,status text,idempotency_key text,payment_method_type text,currency char(3),processing_fee_cents bigint,
 platform_fee_cents bigint,net_amount_cents bigint,paid_at timestamptz,payment_purpose text,refunded_amount_cents bigint default 0
);
create unique index payments_booking_intent_unique on payments(business_id,booking_id,provider_payment_intent_id)
 where provider='stripe' and booking_id is not null and provider_payment_intent_id is not null;
create unique index payments_business_idempotency_unique on payments(business_id,idempotency_key);
create table business_payment_accounts(business_id uuid,provider text,provider_account_id text);
create table billing_audit_events(id uuid default gen_random_uuid(),business_id uuid,customer_id uuid,job_id uuid,
 payment_id uuid,event_type text,metadata jsonb);
create table booking_confirmation_origins(id uuid default gen_random_uuid(),business_id uuid,booking_id uuid,service_job_id uuid,source text,actor_user_id uuid);
create table booking_notification_control(singleton boolean primary key,enabled boolean,activated_at timestamptz);
insert into booking_notification_control values(true,true,now()-interval '1 day');
create table booking_confirmation_events(id uuid default gen_random_uuid(),business_id uuid,origin_id uuid unique,
 booking_id uuid,service_job_id uuid,event_type text default 'booking_confirmed',source text,actor_user_id uuid,
 confirmed_at timestamptz,snapshot jsonb,state text,payment_key text);
create unique index booking_event_unique on booking_confirmation_events(business_id,booking_id,event_type);
create unique index payment_event_unique on booking_confirmation_events(booking_id,event_type,payment_key) where payment_key is not null;
create table rental_operations(id uuid default gen_random_uuid(),business_id uuid,booking_id uuid,job_id uuid,
 operation_type text,booking_number bigint,customer_name text,customer_phone text,service_address text,equipment_summary text,
 status text,starts_at timestamptz,ends_at timestamptz,schedule_confirmed boolean default false,completed_at timestamptz,
 updated_at timestamptz,unique(booking_id,operation_type));

create table rental_return_holds(booking_id uuid primary key references bookings(id),business_id uuid references businesses(id),created_at timestamptz default now());
create table rental_return_receipts(id uuid default gen_random_uuid(),booking_id uuid references bookings(id),business_id uuid references businesses(id),outcome text);

create table business_notifications(business_id uuid,external_resource_id uuid,dedupe_key text,status text,resolved_at timestamptz,updated_at timestamptz,metadata jsonb);
