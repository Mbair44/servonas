-- Supplement the disposable fixture for the real Manage Booking route.
alter table booking_manage_tokens add column expires_at timestamptz,add column last_used_at timestamptz;
alter table payment_webhook_events add column processed_at timestamptz;
alter table bookings add column booking_number bigint default 139,add column deposit_cents bigint default 9250,
 add column discount_cents bigint default 0,add column stripe_customer_id text,
 add column payment_request_expires_at timestamptz,add column payment_request_never_expires boolean default false,
 add column sms_consent boolean default false;
create table jira183_test_audits(id uuid primary key default gen_random_uuid(),kind text,payload jsonb);
