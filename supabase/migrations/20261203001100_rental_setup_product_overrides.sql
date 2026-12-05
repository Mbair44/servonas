alter table public.rental_setup_service_settings add column if not exists product_overrides jsonb not null default '{}'::jsonb;
