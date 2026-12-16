-- Read-only diagnostic. Supply the authorized business ID before use.
-- Replace :business_id with a quoted UUID in the SQL editor.
select b.id booking_id,b.booking_number,b.status,b.electrical_snapshot,
       b.power_selection,b.generator_coverage_confirmed
from public.jobs j join public.bookings b on b.job_id=j.id and b.business_id=j.business_id
where j.business_id=:business_id::uuid and j.job_number=137;

select i.id booking_item_id,i.inventory_item_id,i.item_name_snapshot,i.quantity booked_quantity,
       r.id reservation_id,r.listing_inventory_item_id,r.resource_inventory_item_id,
       r.resource_name_snapshot,r.quantity resource_quantity,r.revenue_allocation_weight
from public.jobs j join public.bookings b on b.job_id=j.id and b.business_id=j.business_id
join public.booking_items i on i.booking_id=b.id
left join public.booking_inventory_reservations r
 on r.booking_item_id=i.id and r.booking_id=b.id and r.business_id=b.business_id
where j.business_id=:business_id::uuid and j.job_number=137 order by i.id,r.id;

select s.bundle_snapshot,s.selection_snapshot
from public.jobs j join public.bookings b on b.job_id=j.id and b.business_id=j.business_id
join public.booking_bundle_selections s on s.booking_id=b.id
where j.business_id=:business_id::uuid and j.job_number=137;
