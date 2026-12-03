-- Bug #9: an office reschedule preserves the agreed financial snapshot while
-- moving the linked booking's operational reservations atomically. Repricing is
-- deliberately outside this operation: it requires an authoritative tax amendment.
begin;

create or replace function public.reschedule_linked_booking_operations()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_booking public.bookings%rowtype;
  v_buffer integer;
  v_timezone text;
  v_resource record;
  v_reserved integer;
  v_start_date date;
  v_end_date date;
  v_before jsonb;
  v_after jsonb;
begin
  if new.starts_at is not distinct from old.starts_at
     and new.ends_at is not distinct from old.ends_at then
    return new;
  end if;
  if new.starts_at is null or new.ends_at is null or new.ends_at <= new.starts_at then
    raise exception 'Linked rental bookings require a valid start and end time.';
  end if;

  select * into v_booking from public.bookings
  where business_id=new.business_id and job_id=new.id
    and status not in ('cancelled','canceled','expired','refunded')
  for update;
  if not found then return new; end if;

  select coalesce(buffer_minutes,60),coalesce(timezone,'America/Phoenix') into v_buffer,v_timezone
  from public.booking_settings where business_id=new.business_id;
  v_buffer:=coalesce(v_buffer,60); v_timezone:=coalesce(v_timezone,'America/Phoenix');
  v_start_date:=(new.starts_at at time zone v_timezone)::date;
  v_end_date:=((new.ends_at - interval '1 second') at time zone v_timezone)::date;

  -- Lock resource rows in a deterministic order before checking other bookings.
  for v_resource in
    select r.resource_inventory_item_id,sum(r.quantity)::integer quantity,i.name,i.stock_quantity
    from public.booking_inventory_reservations r
    join public.inventory_items i on i.id=r.resource_inventory_item_id and i.business_id=new.business_id
    where r.booking_id=v_booking.id group by r.resource_inventory_item_id,i.name,i.stock_quantity order by r.resource_inventory_item_id
  loop
    perform pg_advisory_xact_lock(hashtextextended(v_resource.resource_inventory_item_id::text,0));
    if exists(select 1 from public.blocked_dates d where d.inventory_item_id=v_resource.resource_inventory_item_id and d.blocked_date between v_start_date and v_end_date) then
      raise exception '% is blocked during the requested rental period.',v_resource.name;
    end if;
    select coalesce(sum(r.quantity),0)::integer into v_reserved
    from public.booking_inventory_reservations r join public.bookings b on b.id=r.booking_id
    where r.resource_inventory_item_id=v_resource.resource_inventory_item_id and r.booking_id<>v_booking.id
      and b.status in ('pending_payment','paid','confirmed')
      and r.rental_starts_at < new.ends_at+make_interval(mins=>v_buffer)
      and r.rental_ends_at+make_interval(mins=>v_buffer) > new.starts_at;
    if v_reserved+v_resource.quantity>v_resource.stock_quantity then
      raise exception '% is already reserved for the requested rental period.',v_resource.name;
    end if;
  end loop;

  v_before:=jsonb_build_object('rental_starts_at',v_booking.rental_starts_at,'rental_ends_at',v_booking.rental_ends_at,'subtotal_cents',v_booking.subtotal_cents,'discount_cents',v_booking.discount_cents,'tax_cents',v_booking.tax_cents,'total_cents',v_booking.total_cents,'amount_paid_cents',v_booking.amount_paid_cents,'balance_due_cents',v_booking.balance_due_cents);
  update public.bookings set rental_starts_at=new.starts_at,rental_ends_at=new.ends_at,
    balance_charge_scheduled_for=case when balance_charge_scheduled_for is not null and coalesce(balance_due_cents,0)>0 then new.ends_at else balance_charge_scheduled_for end,
    -- A reminder is specific to the old event date. Preserve its delivered
    -- history below, then make the new date eligible for the normal cron.
    reminder_sms_sent_at=null,
    updated_at=now() where id=v_booking.id and business_id=new.business_id;
  update public.booking_inventory_reservations set rental_starts_at=new.starts_at,rental_ends_at=new.ends_at where booking_id=v_booking.id and business_id=new.business_id;
  update public.booking_items set rental_date=v_start_date where booking_id=v_booking.id;
  -- The lifecycle sender deduplicates reminders by booking. Retain the prior
  -- sent event under an immutable old-date key so it cannot block the newly
  -- scheduled reminder from being claimed for this reschedule.
  update public.job_communication_events set event_key=event_key||':rescheduled:'||extract(epoch from new.starts_at)::bigint::text
  where job_id=new.id and channel='sms' and template_key='reminder' and status='sent'
    and event_key='booking:'||v_booking.id::text;
  -- Do not send an offer containing the old event date. Only unsent records are
  -- changed; customer-visible history remains immutable.
  update public.smart_upsell_sms_deliveries d set status='skipped',skipped_at=now(),
    last_error='Skipped because the linked booking was rescheduled.',updated_at=now()
  from public.smart_upsell_offers o where o.id=d.offer_id and o.business_id=new.business_id
    and o.booking_id=v_booking.id and o.status='pending' and d.status in ('queued','failed');
  update public.smart_upsell_offers set status='canceled',canceled_at=now(),updated_at=now(),
    request_key=request_key||':rescheduled:'||extract(epoch from new.starts_at)::bigint::text,
    event_date=v_start_date,rental_starts_at=new.starts_at,rental_ends_at=new.ends_at,
    offer_metadata=offer_metadata||jsonb_build_object('canceled_reason','booking_rescheduled','rescheduled_at',now())
  where business_id=new.business_id and booking_id=v_booking.id and status='pending';
  select jsonb_build_object('rental_starts_at',rental_starts_at,'rental_ends_at',rental_ends_at,'subtotal_cents',subtotal_cents,'discount_cents',discount_cents,'tax_cents',tax_cents,'total_cents',total_cents,'amount_paid_cents',amount_paid_cents,'balance_due_cents',balance_due_cents) into v_after from public.bookings where id=v_booking.id;
  insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,old_values,new_values,resulting_total_cents,resulting_balance_due_cents)
  values(v_booking.id,new.business_id,'staff','rental_rescheduled_keep_existing_pricing',v_before,v_after,v_booking.total_cents,v_booking.balance_due_cents);
  return new;
end $$;

drop trigger if exists reschedule_linked_booking_operations on public.jobs;
create trigger reschedule_linked_booking_operations
before update of starts_at,ends_at on public.jobs
for each row execute function public.reschedule_linked_booking_operations();

commit;
