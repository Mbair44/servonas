-- Targeted test prerequisites only, not a production schema dump.
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function public.is_servonas_platform_admin() returns boolean language sql stable as $$select coalesce(current_setting('test.admin',true),'')='yes'$$;
create table businesses(id uuid primary key default gen_random_uuid(),name text,is_deleted boolean default false,owner_user_id uuid,updated_at timestamptz);
create table platform_business_owner_setups(business_id uuid primary key references businesses,owner_email text,owner_status text,owner_invited_at timestamptz,owner_activated_at timestamptz,last_activation_link text,updated_at timestamptz,customer_type text);
create table business_members(business_id uuid references businesses,user_id uuid references auth.users,role text,primary key(business_id,user_id));
create table platform_business_admin_events(business_id uuid,business_name text,event_type text,actor_user_id uuid,metadata jsonb);
create table business_entitlements(id uuid primary key default gen_random_uuid(),business_id uuid references businesses,entitlement_key text,status text,source text,metadata jsonb,starts_at timestamptz default now(),ends_at timestamptz);
create table business_entitlement_audit_events(business_id uuid,entitlement_id uuid,event_type text,actor_user_id uuid,entitlement_key text,status text,metadata jsonb);
create function grant_pilot_entitlement_admin(p_business_id uuid,p_reason text) returns business_entitlements language plpgsql set search_path=public,auth as $$
declare e business_entitlements;
begin
 if not is_servonas_platform_admin() then raise exception 'admin required' using errcode='42501'; end if;
 if exists(select 1 from business_entitlements where business_id=p_business_id and status in ('active','scheduled','grace_period')) then raise exception 'already exists'; end if;
 insert into business_entitlements(business_id,entitlement_key,status,source,metadata) values(p_business_id,'pilot','active','manual',jsonb_build_object('reason',p_reason)) returning * into e;
 insert into business_entitlement_audit_events(business_id,entitlement_id,event_type) values(p_business_id,e.id,'pilot_entitlement_granted');
 return e;
end $$;
create table business_pricing_profiles(business_id uuid primary key references businesses,plan_key text,billing_anchor_at timestamptz,rollout_enabled boolean);
create table manual_booking_usage_ledger(id uuid primary key default gen_random_uuid(),business_id uuid references businesses,cycle_starts_at timestamptz,request_key text,actor_user_id uuid references auth.users,origin text,state text,finalized_at timestamptz,unique(business_id,request_key));
create function pricing_billing_cycle_bounds(p_anchor timestamptz,p_at timestamptz default now()) returns table(cycle_starts_at timestamptz,cycle_ends_at timestamptz) language sql immutable as $$select p_anchor,p_anchor+interval '1 month'$$;
