# Runs against the existing disposable mixed-checkout fixture.
sql -qc "create unique index if not exists jobs_business_id_id_unique on public.jobs(business_id,id);
 create unique index if not exists bookings_business_id_id_unique on public.bookings(business_id,id);"
sql -f supabase/migrations/20261204000200_rental_equipment_manifest.sql
manifest_job=85000000-0000-4000-8000-000000000099
manifest_attempt="$(q "$(setup_request 99 2034-04-10 false 0 0)")"
manifest_booking="${manifest_attempt%:*}"
eq "$(q "$(finalize "$manifest_booking" manifest 0)")" finalized 'manifest booking confirmed'
sql -qc "insert into jobs(id,business_id,status,customer_id,title)
 select '$manifest_job',business_id,'completed',customer_id,'Manifest fixture' from bookings where id='$manifest_booking';
 update bookings set job_id='$manifest_job' where id='$manifest_booking';"
eq "$(q "select min(resource_name_snapshot) from booking_inventory_reservations
 where booking_id='$manifest_booking' and resource_inventory_item_id='$table_id'")" 'Table' 'resource name saved by allocator'
sql -qc "update inventory_items set name='Renamed table' where id='$table_id'"
eq "$(q "select min(resource_name_snapshot) from booking_inventory_reservations
 where booking_id='$manifest_booking' and resource_inventory_item_id='$table_id'")" 'Table' 'resource name survives a catalog rename'
manifest_money="$(q "select subtotal_cents||':'||total_cents||':'||balance_due_cents from bookings where id='$manifest_booking'")"
manifest_allocations="$(demand "$manifest_booking")"
write_manifest(){
 printf "set role service_role; insert into rental_manifest_progress
  (business_id,job_id,booking_id,equipment_key,equipment_quantity,phase,quantity,damaged,notes,updated_by)
  values('%s','%s','%s','inventory:%s',6,'%s',%s,%s,'%s','%s')
  on conflict(business_id,job_id,booking_id,phase,equipment_key)
  do update set quantity=excluded.quantity,damaged=excluded.damaged,notes=excluded.notes;"   "$tenant" "$manifest_job" "$manifest_booking" "$table_id" "$1" "$2" "$3" "$4" "$actor"
}
sql -qc "$(write_manifest loading 2 0 '')"
sql -qc "$(write_manifest loading 6 0 '')"
sql -qc "$(write_manifest pickup 5 1 'One missing; one collected with damage')"
eq "$(q "select string_agg(phase||':'||quantity||':'||damaged,',' order by phase) from rental_manifest_progress
 where job_id='$manifest_job'")" loading:6:0,pickup:5:1 'partial collection and completed loading persist separately'
eq "$(q "select notes from rental_manifest_progress where job_id='$manifest_job' and phase='pickup'")" 'One missing; one collected with damage' 'pickup notes persist'
reject_mixed "$(write_manifest pickup 7 0 '')" 'check constraint'
invalid="$(write_manifest loading 6 0 '')"
reject_mixed "${invalid/$manifest_job/$setup_job}" 'not available for this checklist'
reject_mixed "${invalid/$tenant/00000000-0000-0000-0000-000000000002}" 'not available for this checklist'
reject_mixed "${invalid/service_role/authenticated}" 'permission denied'
eq "$(q "select has_table_privilege('anon','rental_manifest_progress','select')")" f 'anonymous role has no manifest storage access'
eq "$(q "select status from jobs where id='$manifest_job'")" completed 'pickup does not change completed job status'
eq "$(q "select subtotal_cents||':'||total_cents||':'||balance_due_cents from bookings where id='$manifest_booking'")" "$manifest_money" 'checklists preserve booking money'
eq "$(demand "$manifest_booking")" "$manifest_allocations" 'checklists preserve physical allocations'
echo 'Rental equipment manifest PostgreSQL fixture passed.'
