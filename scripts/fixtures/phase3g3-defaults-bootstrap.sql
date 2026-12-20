alter table public.businesses add column timezone text not null default 'America/Phoenix',add column country text not null default 'US';
 create table public.booking_settings(business_id uuid primary key references businesses(id),public_slug text not null,
 enabled boolean default false,timezone text default 'America/Phoenix',rental_deposit_percent numeric(5,2) default 25,
 standard_rental_hours integer default 24,allow_multi_day_rentals boolean default false,additional_day_pricing_type text default 'full_price',
 updated_at timestamptz default now(),updated_by uuid);
 create table public.booking_availability(id uuid primary key default gen_random_uuid(),business_id uuid references businesses(id),weekday smallint,start_time time,end_time time,active boolean);
 create table public.business_inbound_sms_settings(business_id uuid primary key references businesses(id),enabled boolean default false,auto_reply_enabled boolean default true);
 create table public.business_notification_preferences(business_id uuid primary key references businesses(id),google_reviews_enabled boolean default true,marketing_enabled boolean default true,payments_enabled boolean default true);
