-- Focused embedded PostgreSQL fixture, not a full Supabase schema rehearsal.
alter table public.businesses add column industry_profile text,add column operating_model text,add column city text,add column state text;
alter table public.business_entitlements add column version integer not null default 1,
 add column updated_at timestamptz default now(),add column superseded_by_entitlement_id uuid references public.business_entitlements(id);
alter table public.business_website_settings add column primary_color text,add column secondary_color text,
 add column updated_at timestamptz default now(),add column published_at timestamptz,
 add column hero_subheading text,add column about_text text,add column rental_waiver_policy_text text default 'Existing waiver';
create function public.has_business_role(b uuid,roles text[]) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.business_members where business_id=b and user_id=auth.uid() and role=any(roles))
$$;
create table public.rental_inventory_categories(id uuid primary key default gen_random_uuid(),business_id uuid references businesses,name text);
create unique index category_name on public.rental_inventory_categories(business_id,lower(btrim(name)));
create table public.inventory_items(id uuid primary key default gen_random_uuid(),business_id uuid references businesses,
 name text,slug text,category_id uuid,category text,daily_price_cents integer,stock_quantity integer,active boolean,power_outlets_required integer,operator_mode text default 'none',operator_hourly_rate_cents integer);
-- The reconstructed legacy rental_agreements table has no tenant columns.
create table public.rental_agreements(id uuid primary key);
create table public.booking_settings(business_id uuid primary key,public_slug text unique,timezone text,
 rental_deposit_percent numeric,standard_rental_hours integer,allow_multi_day_rentals boolean,
 additional_day_pricing_type text,enabled boolean default false,updated_at timestamptz,updated_by uuid);
create table public.booking_availability(business_id uuid,weekday integer,start_time time,end_time time,active boolean);
create table public.business_billing_settings(business_id uuid primary key,tax_enabled boolean,default_tax_rate_basis_points integer,tax_calculation_method text);
create table public.delivery_fee_settings(business_id uuid primary key,enabled boolean,origin_address_line1 text,
 origin_city text,origin_state text,origin_postal_code text,pricing_method text,per_mile_rate_cents integer,
 maximum_distance_miles numeric,outside_area_action text,updated_by uuid,updated_at timestamptz,
 origin_place_id text,origin_latitude double precision,origin_longitude double precision);
create table public.business_payment_accounts(business_id uuid,provider text,onboarding_status text,charges_enabled boolean,payouts_enabled boolean);
-- Exercise the activation trigger as an ordinary editor; production uses tenant RLS.
grant select,update on public.inventory_items to authenticated;
