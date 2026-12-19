-- Minimal native PostgreSQL fixture. This is not a full Supabase schema rehearsal.
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon,service_role;
create table public.businesses(id uuid primary key default gen_random_uuid(),name text,display_name text,slug text unique,
 owner_user_id uuid,business_model text,email text,primary_color text,enabled_modules jsonb,onboarding_completed_at timestamptz,
 industry_profile text,operating_model text,is_deleted boolean default false,updated_at timestamptz default now());
create table public.business_members(business_id uuid references businesses,user_id uuid references auth.users,role text,primary key(business_id,user_id));
create table public.business_entitlements(id uuid primary key default gen_random_uuid(),business_id uuid references businesses,
 entitlement_key text,status text,source text,metadata jsonb,created_by uuid,updated_by uuid,updated_at timestamptz default now(),
 version integer default 1,superseded_by_entitlement_id uuid,starts_at timestamptz default now(),ends_at timestamptz);
create table public.business_entitlement_audit_events(business_id uuid,entitlement_id uuid,event_type text,actor_user_id uuid,entitlement_key text,status text,metadata jsonb);
create table public.business_onboarding_states(business_id uuid,status text,current_step integer,completed_steps text[],started_at timestamptz,updated_by uuid);
create table public.business_onboarding_audit_events(business_id uuid,event_type text,actor_user_id uuid,status text,metadata jsonb);
create table public.customer_onboarding(business_id uuid primary key,initial_user_id uuid unique,journey text,current_step integer);
create table public.business_website_settings(business_id uuid primary key,public_slug text,status text,template_key text,hero_heading text,
 request_service_enabled boolean,booking_enabled boolean,updated_by uuid);
create table public.business_website_onboarding_states(business_id uuid primary key,source text);
create table public.website_builder_drafts(business_id uuid,claimed_by_user_id uuid);
create table public.secure_foundation_rollout_control(id boolean primary key,paused boolean not null);
insert into public.secure_foundation_rollout_control values(true,true);
-- The specialized website engine is a stub in this fixture; its wrapper and grants are real.
create function public.create_website_first_workspace(text,text,text,text,text,text,text,text,text[],text,text,text,text)
returns public.businesses language plpgsql security definer as $$
declare b public.businesses;
begin
 insert into public.businesses(name,slug,owner_user_id,email) values($1,$2,auth.uid(),$3) returning * into b;
 insert into public.business_members values(b.id,auth.uid(),'owner');
 insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata)
 values(b.id,'pilot','active','pilot','{"provisioned_by":"website_first_onboarding"}');
 insert into public.business_website_onboarding_states values(b.id,$10);
 return b;
end $$;
create function public.create_anonymous_website_first_workspace(text,text,text,text,text,text,text,text,text[],text,text,text,text)
returns public.businesses language sql as $$select null::public.businesses$$;
create function public.create_guided_business_workspace(text,text,text,text,text,text,text,text,text,text,text,text)
returns public.businesses language sql as $$select null::public.businesses$$;
create table public.business_pricing_profiles(business_id uuid primary key,plan_key text,billing_anchor_at timestamptz,rollout_enabled boolean);
create table public.manual_booking_usage_ledger(id uuid primary key default gen_random_uuid(),business_id uuid references businesses,
 cycle_starts_at timestamptz,request_key text,actor_user_id uuid,origin text,state text,finalized_at timestamptz,unique(business_id,request_key));
create function public.provision_website_builder_draft(text,text,text,text,text,text,text,text,text,text,text[],text,text,text,text,uuid)
returns public.businesses language sql as $$select null::public.businesses$$;
