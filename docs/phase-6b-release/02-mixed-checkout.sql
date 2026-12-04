\set ON_ERROR_STOP on
-- Batch 2: mixed reservation, pricing, payment, documents and finalization.
-- Schedule with a short maintenance window because function replacement and grants
-- must be coordinated with the application deployment.
do $$ begin
  if to_regclass('public.rental_bundles') is null then raise exception 'Missing rental bundle foundation'; end if;
  if to_regclass('public.bookings') is null then raise exception 'Missing public.bookings'; end if;
  if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='create_assisted_rental_booking') then raise exception 'Missing assisted booking RPC; do not apply mixed migrations'; end if;
end $$;
\ir ../../supabase/migrations/20261203000100_mixed_package_reservation.sql
\ir ../../supabase/migrations/20261203000250_mixed_checkout_payment_state.sql
\ir ../../supabase/migrations/20261203000300_mixed_shared_listing_allocation.sql
\ir ../../supabase/migrations/20261203000400_mixed_booking_documents.sql
\ir ../../supabase/migrations/20261203000500_mixed_checkout_finalization.sql
\ir ../../supabase/migrations/20261203000600_authoritative_assisted_rental_tax.sql
