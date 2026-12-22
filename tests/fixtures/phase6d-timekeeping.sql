-- Run only against the disposable PostgreSQL instance created by the test script.
create extension pgcrypto;
create role authenticated;
create role anon;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.businesses(id uuid primary key,owner_user_id uuid);
create table public.employees(id uuid not null,business_id uuid not null,auth_user_id uuid,is_active boolean not null default true,primary key(business_id,id));
create table public.business_members(business_id uuid,user_id uuid,role text);
create function public.has_business_role(p_business_id uuid,p_roles text[]) returns boolean
language sql stable security definer set search_path=public as
  $$select exists(select 1 from public.business_members where business_id=p_business_id and user_id=auth.uid() and role=any(p_roles))$$;
