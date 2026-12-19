-- Extends the isolated P0 custody fixture with the existing workflow objects.
alter table public.businesses add column industry_profile text;
alter table public.jobs add column status text, add column work_completed_at timestamptz,
 add column updated_at timestamptz, add column updated_by uuid, add column recurring_service_series_id uuid,
 add column assigned_technician_id uuid, add column actual_arrival_at timestamptz,
 add column work_started_at timestamptz;
create table public.technician_profiles(id uuid primary key,business_id uuid,employee_id uuid,
 member_user_id uuid,is_active boolean,is_technician boolean,can_be_assigned_jobs boolean,technician_status text);
create table public.pool_service_logs(business_id uuid,job_id uuid,status text);
create table public.rental_operations(id uuid primary key,business_id uuid,booking_id uuid,job_id uuid,
 operation_type text,status text,schedule_confirmed boolean,completed_at timestamptz,updated_at timestamptz,updated_by uuid);
create table public.rental_manifest_progress(booking_id uuid,job_id uuid,phase text,equipment_key text,quantity bigint,equipment_quantity bigint);
create table public.job_mutation_requests(business_id uuid,job_id uuid,actor_user_id uuid,operation text,
 request_id uuid,request_fingerprint text,outcome jsonb);
create table public.rental_operation_events(business_id uuid,booking_id uuid,operation_id uuid,actor_id uuid,
 actor_employee_id uuid,actor_name text,operation_type text,from_status text,to_status text,request_id uuid,request_fingerprint text);
create function public.is_active_primary_job_technician(b uuid,j uuid) returns boolean language sql stable security definer as
 $$select public.is_active_assigned_job_technician(b,j)$$;
create function public.is_active_assigned_rental_operation(b uuid,o uuid) returns boolean language sql stable security definer as
 $$select exists(select 1 from public.rental_operations r where r.id=o and r.business_id=b and public.is_active_assigned_job_technician(b,r.job_id))$$;
create function public.timeline_actor_name(u uuid) returns text language sql as $$select 'Fixture'::text$$;
create extension if not exists pgcrypto;
grant select,insert,update on public.jobs to authenticated;
