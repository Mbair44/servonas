-- Read-only production inspection for Copper State Bounce.
-- Schema-validated against public.rental_delivery_rules and its JSONB zone overrides.
select
  r.id,
  r.business_id,
  r.name,
  r.active,
  r.categories,
  r.minimum_rental_subtotal_cents,
  r.delivery_fee_override_cents,
  r.zone_overrides,
  zone.key as zone_limit,
  case when jsonb_typeof(zone.value) = 'number' then (zone.value)::text::bigint end as zone_override_cents,
  r.city_overrides,
  r.updated_at
from public.rental_delivery_rules r
left join lateral jsonb_each(coalesce(r.zone_overrides, '{}'::jsonb)) zone on true
where r.business_id = 'cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid
order by r.active desc, r.updated_at desc, r.id, zone.key;
