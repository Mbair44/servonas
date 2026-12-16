-- Read-only diagnostic for job #137. Replace NULL below with the authorized
-- business UUID, for example 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'::uuid.
-- One result set, grouped by section. No functions with write side effects.
-- Manifest projection follows the application grouping after validation;
-- a version-2 bundle mismatch can instead make the UI show "unavailable".
with params as (
 select null::uuid as business_id, 137 as job_number
), target as (
 select b.id booking_id,b.business_id,b.booking_number,b.status,
        b.electrical_snapshot,b.power_selection,b.generator_coverage_confirmed,j.id job_id
 from params p join public.jobs j on j.business_id=p.business_id and j.job_number=p.job_number
 join public.bookings b on b.job_id=j.id and b.business_id=j.business_id
), lines as (
 select i.id,i.inventory_item_id,i.item_name_snapshot,i.quantity,i.status
 from target t join public.booking_items i on i.booking_id=t.booking_id
), allocations as (
 select r.id,r.booking_item_id,r.listing_inventory_item_id,r.resource_inventory_item_id,
        r.resource_name_snapshot,r.quantity,r.revenue_allocation_weight,
        r.rental_starts_at,r.rental_ends_at
 from target t join public.booking_inventory_reservations r
 on r.booking_id=t.booking_id and r.business_id=t.business_id
 where r.booking_item_id is not null
), bundles as (
 select s.bundle_snapshot,s.selection_snapshot
 from target t join public.booking_bundle_selections s on s.booking_id=t.booking_id
), direct_components as (
 select 'direct'::text source, x.value line, 1::numeric multiplier
 from bundles b cross join lateral jsonb_array_elements(
  case when jsonb_typeof(b.selection_snapshot->'direct')='array'
   then b.selection_snapshot->'direct' else '[]'::jsonb end) x
 union all
 select 'package', c.value,
  case when p.value->>'quantity' ~ '^[0-9]+$' then (p.value->>'quantity')::numeric end
 from bundles b cross join lateral jsonb_array_elements(
  case when jsonb_typeof(b.bundle_snapshot->'packages')='array'
   then b.bundle_snapshot->'packages' else '[]'::jsonb end) p
 cross join lateral jsonb_array_elements(case when jsonb_typeof(p.value->'components')='array'
  then p.value->'components' else '[]'::jsonb end) c
), expanded as (
 select source,line->>'inventoryItemId' inventory_item_id,line->>'name' name,
  case when line->>'quantity' ~ '^[0-9]+$' then (line->>'quantity')::numeric*multiplier end quantity
 from direct_components
), electrical_items as (
 select e.ordinality snapshot_position,e.value->>'id' inventory_item_id,
  e.value->>'name' name,e.value->>'state' state,
  case when e.value->>'quantity' ~ '^[0-9]+$' then (e.value->>'quantity')::numeric end quantity,
  e.value->'devices' devices
 from target t cross join lateral jsonb_array_elements(
  case when jsonb_typeof(t.electrical_snapshot->'items')='array'
   then t.electrical_snapshot->'items' else '[]'::jsonb end) with ordinality e
), electrical_counts as (
 select e.*, coalesce((select sum(case when d.value->>'count' ~ '^[0-9]+$'
   then (d.value->>'count')::numeric end) from jsonb_array_elements(
    case when jsonb_typeof(e.devices)='array' then e.devices else '[]'::jsonb end) d),0)
   * e.quantity configured_device_count
 from electrical_items e
), duplicate_keys as (
 select booking_item_id,resource_inventory_item_id,count(*) projection_count,
        array_agg(id order by id) reservation_ids,array_agg(quantity order by id) quantities
 from allocations group by booking_item_id,resource_inventory_item_id having count(*)>1
), manifest_input as (
 -- The employee checklist uses physical allocations when any exist.
 select a.resource_inventory_item_id::text identifier,
  coalesce(nullif(btrim(a.resource_name_snapshot),''),
    (select nullif(btrim(l.item_name_snapshot),'') from lines l
     where l.inventory_item_id=a.resource_inventory_item_id order by l.id limit 1)) name,
  a.quantity, a.booking_item_id sort_key
 from allocations a
 union all
 select l.inventory_item_id::text,l.item_name_snapshot,l.quantity,l.id
 from lines l where not exists(select 1 from allocations)
), manifest_rows as (
 select identifier,(array_agg(name order by sort_key))[1] name,sum(quantity) quantity,
        count(*) contributing_rows
 from manifest_input group by identifier
), sections as (
 select '01_booking' section,to_jsonb(t) - 'electrical_snapshot' detail from target t
 union all select '02_accepted_booking_item',to_jsonb(l) from lines l
 union all select '03_physical_reservation',to_jsonb(a) from allocations a
 union all select '04_bundle_snapshot',jsonb_build_object('version',b.bundle_snapshot->'version',
  'bundle_snapshot',b.bundle_snapshot,'selection_snapshot',b.selection_snapshot) from bundles b
 union all select '05_expanded_component',to_jsonb(e) from expanded e
 union all select '06_duplicate_allocation_key',to_jsonb(d) from duplicate_keys d
 union all select '07_electrical_snapshot_item',to_jsonb(e) from electrical_counts e
 union all select '08_electrical_summary',jsonb_build_object(
  'state',t.electrical_snapshot->'state','deviceCount',t.electrical_snapshot->'deviceCount',
  'generatorSelected',t.electrical_snapshot->'generatorSelected',
  'assessment',t.electrical_snapshot->'assessment','officeReview',t.electrical_snapshot->'officeReview',
  'customerAnswer',t.electrical_snapshot->'customerAnswer',
  'approvalPresent',coalesce(t.electrical_snapshot ? 'approval',false),
  'configuredDeviceCountFromItems',(select sum(configured_device_count) from electrical_counts)) from target t
 union all select '09_manifest_equipment_projection',to_jsonb(m) from manifest_rows m
 union all select '10_quantity_comparison',jsonb_build_object(
  'inventory_item_id',ids.id,'accepted_quantity',coalesce((select sum(l.quantity) from lines l where l.inventory_item_id::text=ids.id),0),
  'physical_projection_quantity',coalesce((select sum(m.quantity) from manifest_rows m where m.identifier=ids.id),0),
  'expanded_quantity', (select sum(e.quantity) from expanded e where e.inventory_item_id=ids.id),
  'electrical_snapshot_quantity', (select sum(e.quantity) from electrical_items e where e.inventory_item_id=ids.id))
 from (select inventory_item_id::text id from lines union select identifier from manifest_rows
       union select inventory_item_id from electrical_items union select inventory_item_id from expanded) ids
 union all select '11_legacy_outlet_configuration',jsonb_build_object(
  'inventory_item_id',i.id,'legacy_outlets_per_unit',i.power_outlets_required,
  'booked_quantity',(select sum(l.quantity) from lines l where l.inventory_item_id=i.id),
  'note','Legacy outlet configuration is not proof of device load or generator capacity')
 from target t join public.inventory_items i on i.business_id=t.business_id
 where exists(select 1 from lines l where l.inventory_item_id=i.id)
)
select section,detail from sections order by section,detail::text;
-- Empty section 06 means no duplicate ledger keys were found. The projection
-- excludes banner/generator accessory rows, which the UI lists separately.
-- Inspect version-2 component and booking-line consistency before interpreting
-- section 09 as rendered. Legacy bundles may lack expansion evidence.
