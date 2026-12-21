\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function public.test_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create table public.business_members(business_id uuid,user_id uuid,role text,primary key(business_id,user_id));
create table public.employees(id uuid primary key,business_id uuid,auth_user_id uuid,is_active boolean);
create table public.technician_profiles(id uuid primary key,business_id uuid,member_user_id uuid,employee_id uuid,is_active boolean,is_technician boolean,can_be_assigned_jobs boolean);
create table public.jobs(id uuid primary key,business_id uuid,is_deleted boolean not null default false);
create table public.bookings(id uuid primary key,business_id uuid,job_id uuid,status text);
create table public.job_assignments(business_id uuid,job_id uuid,technician_id uuid,is_active boolean);
create table public.rental_operations(id uuid primary key,business_id uuid,booking_id uuid,job_id uuid,operation_type text,status text);
create table public.rental_operation_assignments(business_id uuid,operation_id uuid,technician_id uuid,is_active boolean);
create table public.inventory_items(id uuid primary key,business_id uuid,name text);
create table public.booking_inventory_reservations(business_id uuid,booking_id uuid,resource_inventory_item_id uuid,resource_name_snapshot text,quantity integer);
create table public.booking_themed_banner_reservations(business_id uuid,booking_id uuid,banner_id uuid,name_snapshot text,quantity integer);
create table public.rental_return_receipts(id uuid default gen_random_uuid() primary key,business_id uuid,booking_id uuid,job_id uuid,employee_id uuid,actor_user_id uuid,request_id uuid,outcome text,manifest jsonb,item_report jsonb,resolution_note text,unique(business_id,request_id));
create unique index one_return on public.rental_return_receipts(booking_id) where outcome='returned';
create function public.is_business_member(b uuid) returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from business_members where business_id=b and user_id=auth.uid())$$;
create function public.has_business_role(b uuid,roles text[]) returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from business_members where business_id=b and user_id=auth.uid() and role=any(roles))$$;
grant usage on schema public,auth to authenticated,anon;
grant execute on function auth.uid(),public.test_id(text) to authenticated;

alter table rental_operations add column schedule_confirmed boolean default true, add column completed_at timestamptz, add column updated_at timestamptz, add column updated_by uuid;
create table rental_operation_events(business_id uuid,booking_id uuid,operation_id uuid,actor_id uuid,actor_employee_id uuid,actor_name text,operation_type text,from_status text,to_status text,request_id uuid,request_fingerprint text,unique(operation_id,actor_id,request_id));
create table business_job_workflow_settings(business_id uuid primary key,enforce_operational_workflow boolean,enforced_roles text[]);
create table rental_manifest_progress(booking_id uuid,job_id uuid,phase text,equipment_key text,quantity integer,equipment_quantity integer);
create function public.timeline_actor_name(uuid) returns text language sql as $$select 'Test actor'::text$$;
