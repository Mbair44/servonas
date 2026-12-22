create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema storage;
create table auth.users(id uuid primary key,email text,password_hash text);
create function auth.uid() returns uuid language sql stable as $$
 select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
 $$;
create table public.businesses(id uuid primary key,name text,owner_user_id uuid,is_deleted boolean default false);
create table public.business_members(business_id uuid references businesses(id),user_id uuid,role text,primary key(business_id,user_id));
create table public.employees(id uuid primary key,business_id uuid,auth_user_id uuid,is_active boolean);
create table public.technician_profiles(id uuid primary key,business_id uuid,employee_id uuid,member_user_id uuid,is_active boolean,is_technician boolean,can_be_assigned_jobs boolean);
create table public.customers(id uuid primary key,business_id uuid,first_name text,last_name text,company_name text,phone text,secondary_phone text,phone_normalized text,is_active boolean default true,is_deleted boolean default false);
create table public.jobs(id uuid primary key,business_id uuid,customer_id uuid,is_deleted boolean default false);
create table public.job_assignments(business_id uuid,job_id uuid,technician_id uuid,assignment_role text,is_active boolean);
create table public.customer_messages(id uuid primary key,business_id uuid,customer_id uuid,counterparty_phone_e164 text,direction text,body text,status text,source_type text,provider text,provider_message_id text,read_at timestamptz,created_at timestamptz default now(),sent_at timestamptz,received_at timestamptz,updated_at timestamptz);
create table public.customer_message_attachments(id uuid primary key default gen_random_uuid(),business_id uuid,message_id uuid,outbound_request_id uuid,uploaded_by_user_id uuid,ordinal int,direction text,content_type text,file_size_bytes bigint,storage_path text,processing_status text,failure_reason text);
create table public.customer_message_send_requests(business_id uuid,request_id uuid,conversation_key text,body text,attachment_ids uuid[],provider_message_id text,unique(business_id,request_id));
create table public.customer_contact_channels(id uuid default gen_random_uuid(),business_id uuid,customer_id uuid,channel_type text,normalized_value text,is_active boolean,consent_status text);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;
create function public.has_business_role(p_business_id uuid,p_roles text[]) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from business_members where business_id=p_business_id and user_id=auth.uid() and role=any(p_roles))
$$;
create function public.is_business_member(p_business_id uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from business_members where business_id=p_business_id and user_id=auth.uid())
$$;
alter table customer_messages enable row level security;
alter table customer_message_attachments enable row level security;
alter table storage.objects enable row level security;
create policy "members read customer messages" on customer_messages for select to authenticated using(is_business_member(business_id));
create policy "managers manage customer messages" on customer_messages for all to authenticated using(has_business_role(business_id,array['owner','admin','manager'])) with check(has_business_role(business_id,array['owner','admin','manager']));
create policy "members read customer message attachments" on customer_message_attachments for select to authenticated using(is_business_member(business_id));
create policy "managers manage customer message attachments" on customer_message_attachments for all to authenticated using(has_business_role(business_id,array['owner','admin','manager'])) with check(has_business_role(business_id,array['owner','admin','manager']));
create policy "members read customer message media" on storage.objects for select to authenticated using(bucket_id='customer-message-media' and is_business_member(((storage.foldername(name))[1])::uuid));
-- Fixture-only access for membership resolution. Production policies are assessed separately.
grant usage on schema public,auth,storage to authenticated,anon,service_role;
grant select on businesses,business_members,employees,technician_profiles,customers,jobs,job_assignments to authenticated;
grant select,insert,update,delete on customer_messages,customer_message_attachments,storage.objects to authenticated;
grant all on all tables in schema public,storage,auth to service_role;
grant select on customer_contact_channels to authenticated;

create policy "managers upload customer message media" on storage.objects for insert to authenticated
 with check(bucket_id='customer-message-media' and has_business_role(((storage.foldername(name))[1])::uuid,array['owner','admin','manager']));
create policy "managers delete customer message media" on storage.objects for delete to authenticated
 using(bucket_id='customer-message-media' and has_business_role(((storage.foldername(name))[1])::uuid,array['owner','admin','manager']));

-- Production has an overly broad anonymous policy for another bucket.
grant select,insert,update,delete on storage.objects to anon;
create policy "fixture broad anonymous storage" on storage.objects for all to anon using(true) with check(true);
