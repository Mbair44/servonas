create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create function auth.role() returns text language sql stable as $$select nullif(current_setting('request.jwt.claim.role',true),'')$$;
create table businesses(id uuid primary key);
create table jobs(id uuid primary key,business_id uuid,status text,unique(business_id,id));
create table bookings(id uuid primary key,business_id uuid,job_id uuid,created_at timestamptz default now(),
 total_cents bigint,amount_paid_cents bigint,balance_due_cents bigint,payment_reconciliation_status text,
 unique(business_id,id));
create table payments(id uuid primary key,business_id uuid,job_id uuid,booking_id uuid,invoice_id uuid,
 provider text,provider_account_id text,provider_payment_intent_id text,provider_checkout_session_id text,
 amount_cents bigint,status text,failure_code text,failure_message text,failed_at timestamptz,unique(business_id,id));
create table payment_attempts(id uuid primary key,business_id uuid,payment_id uuid,
 provider_payment_intent_id text,status text,failure_code text,failure_reason text,completed_at timestamptz,
 unique(business_id,id));
create table completed_job_payment_operations(id uuid primary key,business_id uuid,job_id uuid,
 payment_id uuid,payment_attempt_id uuid,provider_account_id text,provider_payment_intent_id text,status text,
 reconciliation_evidence jsonb,resolved_at timestamptz,updated_at timestamptz);
create table payment_webhook_events(id uuid primary key default gen_random_uuid(),provider text,
 provider_event_id text,provider_account_id text,event_type text,processing_status text,attempt_count integer,
 payload_hash text,safe_metadata jsonb,last_error text,unique(provider,provider_event_id));
create function lock_booking_financial_operations(uuid,uuid) returns void language plpgsql as $$
 begin perform 1 from bookings where business_id=$1 and id=$2 for update; end $$;
create table completed_job_payment_operation_audits(operation_id uuid,business_id uuid,actor_user_id uuid,action text,evidence jsonb);
create function resolve_quarantined_completed_job_payment_operation(uuid,text,jsonb) returns void language plpgsql as $$begin return; end$$;
create table booking_manage_tokens(business_id uuid,booking_id uuid,token_hash text,revoked_at timestamptz);
create table inventory_custody(job_id uuid,status text);
create table tax_recognition_fixture(payment_id uuid,amount_cents bigint);
