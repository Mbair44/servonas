-- Extend the minimal Phase 2 fixture to exercise the production projection.
alter table jobs add column payment_status text default 'partially_paid',
 add column is_deleted boolean default false, add column updated_at timestamptz default now();
alter table bookings add column status text default 'completed', add column refunded_cents bigint default 0,
 add column updated_at timestamptz default now(), add column balance_charge_scheduled_for timestamptz;
alter table payments add column refunded_amount_cents bigint default 0;
create table invoices(id uuid primary key,business_id uuid,job_id uuid,is_deleted boolean default false,grand_total_cents bigint,amount_refunded_cents bigint default 0);
alter table bookings add column created_at_for_projection timestamptz default now();
-- created_at already exists in the Phase 2 schema.
alter table invoices add column created_at timestamptz default now(),add column balance_due_cents bigint,
 add column status text,add column deposit_required_cents bigint,add column amount_paid_cents bigint,
 add column allow_partial_payments boolean,add column minimum_partial_payment_cents bigint;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
create function has_business_role(uuid,text[]) returns boolean language sql stable as $$select auth.uid() is not null and current_setting('fixture.owner',true)='true'$$;
create function is_assigned_technician(uuid,uuid) returns boolean language sql stable as $$select false$$;
create function can_collect_assigned_job_payment(uuid,uuid) returns boolean language sql stable as $$select false$$;
alter table bookings add column customer_id uuid;
alter table payments alter column id set default gen_random_uuid();
alter table payments add column customer_id uuid,
 add column provider_charge_id text,add column idempotency_key text,add column payment_method_type text,
 add column currency text,add column processing_fee_cents bigint,add column platform_fee_cents bigint,
 add column net_amount_cents bigint,add column paid_at timestamptz,add column payment_purpose text;
create unique index fixture_payment_intent_unique on payments(business_id,booking_id,provider_payment_intent_id)
 where provider='stripe' and booking_id is not null and provider_payment_intent_id is not null;
