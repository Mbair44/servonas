-- Disposable database only. Supabase supplies these objects in its local stack.
do $$ begin
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create schema if not exists storage;
create table if not exists storage.buckets(id text primary key,name text,public boolean);
create table if not exists storage.objects(bucket_id text,name text);
alter table storage.objects enable row level security;
create table public.rental_inventory_categories(id uuid primary key,business_id uuid);
create table public.business_location_pages(business_id uuid,slug text,status text);
create table public.category_website_pages(business_id uuid,slug text,status text);
create table public.promotions(business_id uuid,slug text,landing_page_enabled boolean);
create table public.marketing_pages(business_id uuid,slug text,status text);
