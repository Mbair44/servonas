-- Disposable minimal prerequisites for focused SQL behavior tests.
-- Not a full Supabase migration rehearsal.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
grant usage on schema auth,public to anon,authenticated,service_role;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table public.businesses(
 id uuid primary key default gen_random_uuid(),name text not null,display_name text,slug text unique not null,
 owner_user_id uuid,business_model text,email text,timezone text default 'America/Phoenix',
 primary_color text,enabled_modules jsonb,onboarding_completed_at timestamptz,is_deleted boolean default false
);
create table public.business_members(business_id uuid references businesses(id),user_id uuid references auth.users(id),role text,primary key(business_id,user_id));
create table public.business_onboarding_states(business_id uuid primary key references businesses(id),status text,current_step integer,completed_steps text[],started_at timestamptz,updated_by uuid);
create table public.business_entitlements(id uuid primary key default gen_random_uuid(),business_id uuid references businesses(id),entitlement_key text,status text,source text,metadata jsonb,created_by uuid,updated_by uuid,unique(business_id,entitlement_key));
create table public.business_onboarding_audit_events(business_id uuid references businesses(id),event_type text,actor_user_id uuid,step_key text,status text,metadata jsonb);
create table public.business_entitlement_audit_events(business_id uuid references businesses(id),entitlement_id uuid references business_entitlements(id),event_type text,actor_user_id uuid,entitlement_key text,status text,metadata jsonb);
create table public.business_website_settings(business_id uuid primary key references businesses(id),public_slug text unique,status text,template_key text,hero_heading text,request_service_enabled boolean,booking_enabled boolean,updated_by uuid);
create table public.secure_foundation_rollout_control(id boolean primary key,paused boolean not null);
insert into public.secure_foundation_rollout_control values(true,false);
create function public.is_business_member(id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.business_members m where m.business_id=id and m.user_id=auth.uid())
$$;
