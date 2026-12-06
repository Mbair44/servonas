begin;
-- Tenant-configurable city pricing. Null means inherit the existing mileage quote.
alter table public.rental_delivery_rules
  add column if not exists city_overrides jsonb not null default '{}'::jsonb;
comment on column public.rental_delivery_rules.city_overrides is 'Lowercase city name to delivery fee in cents; only furniture-only rentals use this override, and absent cities inherit mileage pricing.';
commit;
