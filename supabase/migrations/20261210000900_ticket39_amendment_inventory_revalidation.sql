-- Jira #39 Phase 5: reuse the shared rental-inventory locking contract.
-- The trigger runs inside commit_booking_amendment_setup's transaction. It
-- intentionally does not recreate reservations for setup-only amendments.
begin;

create or replace function public.validate_booking_amendment_inventory() returns trigger
language plpgsql security definer set search_path=public as $$
declare
  booking_row public.bookings;
  reservation_row record;
  requested jsonb;
  resource_id uuid;
  requested_quantity integer;
  reserved_quantity integer;
  available_quantity integer;
  buffer_minutes integer;
begin
  select * into booking_row
  from public.bookings
  where id=new.booking_id and business_id=new.business_id
  for update;
  if not found then raise exception 'Amendment booking is unavailable' using errcode='23503'; end if;
  perform public.lock_booking_financial_operations(new.business_id,new.booking_id);

  -- Every amendment commit participates in the same resource lock domain as
  -- checkout reservation writers. This makes setup-only commits safe without
  -- releasing or recreating physical reservations.
  for reservation_row in
    select distinct resource_inventory_item_id
    from public.booking_inventory_reservations
    where business_id=new.business_id and booking_id=new.booking_id
      and resource_inventory_item_id is not null
    order by resource_inventory_item_id
  loop
    perform pg_advisory_xact_lock(hashtextextended(reservation_row.resource_inventory_item_id::text,0));
  end loop;
  perform 1 from public.booking_inventory_reservations
    where business_id=new.business_id and booking_id=new.booking_id for update;

  requested:=new.adjustment_snapshot->'inventoryDelta';
  if requested is null then return new; end if;
  if jsonb_typeof(requested)<>'array' then raise exception 'Inventory amendment evidence is malformed' using errcode='22023'; end if;
  select coalesce(buffer_minutes,60) into buffer_minutes from public.booking_settings where business_id=new.business_id;

  for resource_id,requested_quantity in
    select (entry->>'resourceInventoryItemId')::uuid,(entry->>'quantity')::integer
    from jsonb_array_elements(requested) entry
  loop
    if requested_quantity<0 then raise exception 'Inventory amendment quantity is invalid' using errcode='22023'; end if;
    perform pg_advisory_xact_lock(hashtextextended(resource_id::text,0));
    select coalesce(i.physical_quantity,0) into available_quantity
      from public.inventory_items i where i.id=resource_id and i.business_id=new.business_id for update;
    if not found then raise exception 'Inventory resource is unavailable' using errcode='23503'; end if;
    select coalesce(sum(r.quantity),0)::integer into reserved_quantity
      from public.booking_inventory_reservations r
      join public.bookings other_booking on other_booking.id=r.booking_id
      where r.business_id=new.business_id and r.resource_inventory_item_id=resource_id
        and r.booking_id<>new.booking_id
        and r.rental_starts_at<coalesce(booking_row.rental_ends_at,booking_row.rental_starts_at)+make_interval(mins=>buffer_minutes)
        and r.rental_ends_at+make_interval(mins=>buffer_minutes)>coalesce(booking_row.rental_starts_at,booking_row.rental_ends_at);
    if reserved_quantity+requested_quantity>available_quantity then
      raise exception 'Amendment inventory is no longer available' using errcode='23P01';
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists booking_amendment_inventory_revalidation on public.booking_amendment_financial_adjustments;
create trigger booking_amendment_inventory_revalidation
before insert on public.booking_amendment_financial_adjustments
for each row execute function public.validate_booking_amendment_inventory();

revoke all on function public.validate_booking_amendment_inventory() from public,anon,authenticated;
grant execute on function public.validate_booking_amendment_inventory() to service_role;
commit;
