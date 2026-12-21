-- Disposable local PostgreSQL fixture. Never run against production.
create table public.bookings (
 id uuid primary key,business_id uuid not null,customer_id uuid,job_id uuid,status text,
 total_cents bigint,deposit_cents bigint,amount_paid_cents bigint,balance_due_cents bigint,
 balance_charge_scheduled_for timestamptz,updated_at timestamptz,
 stripe_checkout_session_id text,stripe_payment_intent_id text,paid_at timestamptz,
 discount_cents bigint,discount_id uuid,discount_code text,discount_name text,
 stripe_promotion_code_id text,stripe_coupon_id text
);
create table public.invoices(id uuid primary key,job_id uuid);
create table public.booking_items(booking_id uuid,status text);
create table public.payments(
 id uuid primary key default gen_random_uuid(),business_id uuid,customer_id uuid,booking_id uuid,job_id uuid,invoice_id uuid,
 provider text,provider_account_id text,provider_payment_intent_id text,provider_checkout_session_id text,
 provider_charge_id text,amount_cents bigint,status text,idempotency_key text unique,payment_method_type text,
 currency text,processing_fee_cents bigint,platform_fee_cents bigint,net_amount_cents bigint,
 paid_at timestamptz,payment_purpose text,
 unique(business_id,booking_id,provider_payment_intent_id)
);
-- Confirmation event delivery is outside this isolated transaction test.
create function public.record_booking_confirmation_event(uuid,uuid,uuid) returns void language plpgsql as $$begin return; end;$$;
