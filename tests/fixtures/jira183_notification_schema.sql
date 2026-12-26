-- Only for the disposable PostgreSQL harness.
create table auth.users(id uuid primary key,deleted_at timestamptz,banned_until timestamptz);
alter table businesses add column owner_user_id uuid, add column is_deleted boolean default false, add column name text;
alter table bookings add column booking_number bigint, add column customer_id uuid;
create table business_members(business_id uuid,user_id uuid,role text);
create table employees(business_id uuid,auth_user_id uuid,is_active boolean);
create table mobile_device_registrations(id uuid primary key,business_id uuid,user_id uuid,
 installation_id text,expo_push_token text,is_active boolean,updated_at timestamptz default now());
create table booking_notification_settings(business_id uuid,user_id uuid,privacy_mode boolean);
create table customers(id uuid,business_id uuid,first_name text);

create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
alter table jobs add column job_number bigint;
