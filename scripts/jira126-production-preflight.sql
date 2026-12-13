-- Read-only preflight for Matthew. Run in Supabase SQL Editor.
select current_database(), current_schema(), current_user;
select table_schema, table_name from information_schema.tables
where table_schema='public' and table_name in ('bookings','jobs','rental_operations','rental_operation_assignments','rental_operation_events','rental_operation_assignment_events') order by table_name;
select routine_schema, routine_name, specific_name from information_schema.routines
where routine_schema='public' and routine_name in ('ensure_rental_booking_operations','set_job_technicians_with_rental_sync_v1','sync_rental_parent_assignment_v1','transition_assigned_rental_operation_v1','set_rental_operation_assignment_v1','set_rental_operation_schedule_v1','rental_job_completion_ready','reconcile_rental_parent_after_operation_v1') order by routine_name;
select table_name, trigger_name from information_schema.triggers where event_object_schema='public' and event_object_table in ('bookings','rental_operations','rental_operation_assignments') order by table_name,trigger_name;
select count(*) filter (where coalesce(b.rental_ends_at,j.ends_at)>=now()) as eligible_upcoming_bookings,
       count(r.id) as existing_operations,
       count(r.id) filter (where r.operation_type='delivery') as delivery_operations,
       count(r.id) filter (where r.operation_type='pickup') as pickup_operations
from public.jobs j join public.bookings b on b.job_id=j.id and b.business_id=j.business_id
left join public.rental_operations r on r.booking_id=b.id
where j.is_deleted=false;
select (select count(*) from public.bookings) as bookings,
       (select count(*) from public.invoices) as invoices,
       (select count(*) from public.payments) as payments,
       (select count(*) from public.booking_inventory_reservations) as inventory_reservations;
select booking_id,operation_type,count(*) as operation_count
from public.rental_operations group by booking_id,operation_type having count(*)<>1;
