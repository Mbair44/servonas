\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.role() returns text language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
grant usage on schema auth,public to anon,authenticated,service_role;
create table public.business_members(business_id uuid,user_id uuid,role text,primary key(business_id,user_id));
create table public.employees(id uuid primary key,business_id uuid,auth_user_id uuid,is_active boolean);
create table public.business_activity(business_id uuid,actor_user_id uuid,action text,entity_type text,entity_id uuid,summary text);
create table public.jobs(id uuid primary key,business_id uuid,is_deleted boolean default false,status text,work_completed_at timestamptz,updated_at timestamptz,updated_by uuid);
create table public.bookings(id uuid primary key,business_id uuid,job_id uuid,status text,total_cents bigint,balance_due_cents bigint,created_at timestamptz default now());
create table public.rental_operations(id uuid primary key,job_id uuid,booking_id uuid);
create table public.invoices(id uuid primary key,business_id uuid,job_id uuid,status text,is_deleted boolean default false,created_at timestamptz default now(),balance_due_cents bigint,grand_total_cents bigint,amount_paid_cents bigint default 0,amount_refunded_cents bigint default 0,deposit_required_cents bigint default 0,paid_at timestamptz,allow_partial_payments boolean default false,minimum_partial_payment_cents bigint);
create table public.payments(id uuid primary key,business_id uuid,invoice_id uuid,provider text,status text,amount_cents bigint,processing_fee_cents bigint default 0,platform_fee_cents bigint default 0,provider_payment_intent_id text,provider_charge_id text,payment_method_type text,provider_receipt_url text,failure_code text,failure_message text,paid_at timestamptz,failed_at timestamptz,canceled_at timestamptz,net_amount_cents bigint);
create table public.invoice_events(business_id uuid,invoice_id uuid,event_type text,metadata jsonb);
create table public.fixture_assignments(business_id uuid,job_id uuid,user_id uuid);
create function public.has_business_role(b uuid,roles text[]) returns boolean language sql stable security definer as
  $$select exists(select 1 from public.business_members where business_id=b and user_id=auth.uid() and role=any(roles))$$;
create function public.is_active_assigned_job_technician(b uuid,j uuid) returns boolean language sql stable security definer as
  $$select exists(select 1 from public.fixture_assignments where business_id=b and job_id=j and user_id=auth.uid())$$;
create function public.is_assigned_technician(b uuid,j uuid) returns boolean language sql stable as
  $$select public.is_active_assigned_job_technician(b,j)$$;
create function public.can_collect_assigned_job_payment(b uuid,j uuid) returns boolean language sql stable as $$select false$$;
create function public.rental_job_completion_ready(j uuid) returns boolean language sql stable as $$select true$$;
-- The runner loads the historical parent and invoice functions before the new migration.
