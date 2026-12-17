create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth,public to anon,authenticated,service_role;
create table businesses(id uuid primary key);
create table employees(id uuid primary key,business_id uuid,auth_user_id uuid,is_active boolean);
create table jobs(id uuid primary key,business_id uuid,is_deleted boolean default false);
create table bookings(id uuid primary key,business_id uuid,job_id uuid,status text,rental_starts_at timestamptz);
create table business_members(business_id uuid,user_id uuid,role text);
create table assignments(business_id uuid,job_id uuid,user_id uuid);
create function public.is_business_member(b uuid) returns boolean language sql stable security definer as
 $$select exists(select 1 from business_members where business_id=b and user_id=auth.uid())$$;
create function public.has_business_role(b uuid,r text[]) returns boolean language sql stable security definer as
 $$select exists(select 1 from business_members where business_id=b and user_id=auth.uid() and role=any(r))$$;
create function public.is_active_assigned_job_technician(b uuid,j uuid) returns boolean language sql stable security definer as
 $$select exists(select 1 from assignments where business_id=b and job_id=j and user_id=auth.uid())$$;
create table inventory_items(id uuid primary key,business_id uuid,name text,stock_quantity bigint,active boolean);
create table booking_inventory_reservations(id uuid primary key,business_id uuid,booking_id uuid,resource_inventory_item_id uuid,resource_name_snapshot text,quantity bigint,rental_starts_at timestamptz,rental_ends_at timestamptz);
create table booking_themed_banner_reservations(id uuid primary key,business_id uuid,booking_id uuid,banner_id uuid,name_snapshot text,quantity integer,rental_starts_at timestamptz,rental_ends_at timestamptz);
create table rental_themed_banners(id uuid primary key,business_id uuid,physical_quantity integer);
create table booking_settings(business_id uuid,timezone text,buffer_minutes integer);
create table blocked_dates(inventory_item_id uuid,blocked_date date);
create table booking_amendment_inventory_holds(business_id uuid,resource_inventory_item_id uuid,amendment_id uuid,rental_starts_at timestamptz,rental_ends_at timestamptz);
create table booking_amendments(id uuid,business_id uuid,booking_id uuid,status text,expires_at timestamptz);
