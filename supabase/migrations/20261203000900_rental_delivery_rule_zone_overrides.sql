alter table public.rental_delivery_rules add column if not exists zone_overrides jsonb not null default '{}'::jsonb;
