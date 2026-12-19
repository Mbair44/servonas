-- Disposable PostgreSQL fixture only. Never run on a shared database.
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated,anon;
create table public.businesses(id uuid primary key);
create table public.inventory_items(id uuid primary key,business_id uuid,active boolean);
create table public.fixture_members(business_id uuid,user_id uuid,role text);
create function public.is_business_member(b uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.fixture_members where business_id=b and user_id=auth.uid())
$$;
create function public.has_business_role(b uuid,roles text[]) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.fixture_members where business_id=b and user_id=auth.uid() and role=any(roles))
$$;
create table public.business_entitlements(id uuid default gen_random_uuid(),business_id uuid,entitlement_key text,
 status text,starts_at timestamptz,ends_at timestamptz,grace_period_ends_at timestamptz,created_at timestamptz default now());
create table public.website_builder_drafts(id uuid primary key,marker text);

-- Sentinel rows represent legacy published content and acquisition drafts.
insert into public.website_builder_drafts values ('00000000-0000-4000-8000-000000000099','protected claim');
create table public.business_website_settings(business_id uuid primary key,template_key text,status text,content text);
insert into public.business_website_settings values ('00000000-0000-4000-8000-000000000020','traditional','published','Copper State Bounce fixture');
