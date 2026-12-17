-- Minimal legacy relations for the native behavioral harness only.
alter table public.jobs add column job_number bigint generated always as identity;
alter table public.jobs add column assigned_technician_id uuid;
create table public.booking_settings(business_id uuid primary key,timezone text not null,
 minimum_notice_hours integer not null default 0,maximum_days_ahead integer not null default 60,
 auto_confirm boolean not null default false,buffer_minutes integer default 0,daily_appointment_limit integer);
create table public.booking_availability(business_id uuid,weekday integer,start_time time,end_time time,active boolean);
create table public.booking_blackouts(business_id uuid,starts_at timestamptz,ends_at timestamptz);
create table public.invoices(business_id uuid,job_id uuid,is_deleted boolean default false,status text,
 deposit_required_cents bigint,amount_paid_cents bigint);
create table public.business_missed_call_settings(business_id uuid primary key,enabled boolean,booking_enabled boolean);
create table public.missed_call_recovery_leads(business_id uuid,job_id uuid,lead_status text,conversation_status text,updated_at timestamptz);
create function public.set_job_primary_technician(uuid,uuid) returns uuid language sql as $$select $2$$;
