begin;

-- Phase 2 presentation controls for the existing rental_bundles model. These
-- do not change reservations, allocation, or booking snapshots.
alter table public.rental_bundles
  add column if not exists image_url text,
  add column if not exists customer_visible boolean not null default true,
  add column if not exists checkout_upsell_eligible boolean not null default false,
  add column if not exists display_order integer not null default 0;

create index if not exists rental_bundles_inventory_admin_idx
  on public.rental_bundles(business_id, status, customer_visible, display_order, updated_at desc);

comment on column public.rental_bundles.customer_visible is 'Allows a published package to be hidden from public package listings without changing historical bookings.';
comment on column public.rental_bundles.checkout_upsell_eligible is 'Marks a published, customer-visible package as eligible for the existing checkout upsell surfaces.';
comment on column public.rental_bundles.display_order is 'Tenant-defined public and admin package ordering.';

notify pgrst, 'reload schema';
commit;
