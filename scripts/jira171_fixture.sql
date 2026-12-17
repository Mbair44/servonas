-- Minimal disposable schema for behavioral testing of the forward migration.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create table auth.users(id uuid primary key);
create table public.businesses(id uuid primary key,name text,timezone text);
create table public.customers(id uuid primary key,business_id uuid,first_name text,last_name text);
create table public.inventory_items(id uuid primary key,business_id uuid,name text);
create table public.bookings(id uuid primary key,business_id uuid not null,customer_id uuid,booking_number bigint,
 status text,created_at timestamptz default now(),total_cents bigint,deposit_cents bigint,amount_paid_cents bigint,balance_due_cents bigint,
 stripe_checkout_session_id text,stripe_payment_intent_id text,discount_cents bigint,discount_id uuid,discount_code text,
 discount_name text,stripe_promotion_code_id text,stripe_coupon_id text,paid_at timestamptz,job_id uuid);
create table public.booking_items(id uuid primary key,booking_id uuid,inventory_item_id uuid,rental_date date,
 item_name_snapshot text,quantity integer,status text);
create table public.booking_bundle_selections(business_id uuid,booking_id uuid,bundle_snapshot jsonb);
create table public.jobs(id uuid primary key default gen_random_uuid(),business_id uuid,created_by uuid,updated_by uuid,request_key uuid,
 customer_id uuid,service_location_id uuid,service_id uuid,title text,description text,internal_notes text,customer_notes text,status text,
 priority text,schedule_commitment text,starts_at timestamptz,ends_at timestamptz,arrival_window_start timestamptz,arrival_window_end timestamptz,
 estimated_duration_minutes integer,service_address text,subtotal numeric,tax_amount numeric,discount_amount numeric,discount_snapshot jsonb,
 total_amount numeric generated always as (greatest(coalesce(subtotal,0)+coalesce(tax_amount,0)-coalesce(discount_amount,0),0)) stored,
 payment_status text,booking_source text,is_return_visit boolean,return_visit_for_job_id uuid,return_visit_reason text,is_deleted boolean default false);
create function public.finalize_mixed_checkout(uuid,uuid,text,jsonb) returns text language plpgsql as $$
begin
 update public.bookings set status='confirmed' where business_id=$1 and id=$2 and status='pending_payment';
 return 'finalized';
end;$$;

-- Preexisting pending reservation must never be enrolled on a later retry.
insert into businesses values('10000000-0000-0000-0000-000000000099','Historical','UTC');
insert into bookings(id,business_id,booking_number,status,total_cents,created_at)
 values('40000000-0000-0000-0000-000000000099','10000000-0000-0000-0000-000000000099',99,'pending_payment',100,'2020-01-01');
