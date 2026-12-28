-- Restore an expired staff quote and its existing bearer links atomically.
create function public.revive_expired_assisted_booking(p_business uuid,p_job uuid,p_actor uuid)
returns boolean language plpgsql security invoker set search_path=public as $$
declare b public.bookings; r record; reserved bigint; buffer integer; deadline timestamptz:=now()+interval '24 hours';
begin
 select * into b from public.bookings where business_id=p_business and job_id=p_job for update;
 if not found or b.status<>'expired' or b.payment_request_expires_at is null
  or b.payment_request_never_expires or coalesce(b.amount_paid_cents,0)<>0
  or coalesce(b.deposit_cents,0)<=0 then raise exception 'Booking is not an expired unpaid payment request.'; end if;
 if not exists(select 1 from public.jobs where id=p_job and business_id=p_business and not is_deleted and status not in ('canceled','declined','completed'))
  then raise exception 'This job is closed or unavailable.'; end if;
 if exists(select 1 from public.booking_bundle_selections where booking_id=b.id and business_id=p_business and bundle_snapshot->>'version'='2')
  then raise exception 'Online checkout bookings require support review.'; end if;
 if exists(select 1 from public.completed_job_payment_operations where business_id=p_business and job_id=p_job and status in ('quarantined','ready','provider_pending','processing','requires_action'))
  then raise exception 'Payment requires review before revival.'; end if;
 if exists(select 1 from public.payments where booking_id=b.id and business_id=p_business and status in ('succeeded','paid','processing','pending','requires_action'))
  then raise exception 'Payment requires review before revival.'; end if;
 if b.rental_ends_at is null or b.rental_ends_at<=now() then raise exception 'The rental period has ended or is unavailable.'; end if;
 if not exists(select 1 from public.booking_manage_tokens where booking_id=b.id and business_id=p_business and revoked_at is null)
  then raise exception 'No existing manage link is available.'; end if;
 if not exists(select 1 from public.booking_inventory_reservations where booking_id=b.id and business_id=p_business)
  then raise exception 'Inventory reservation details require review.'; end if;
 if exists(select 1 from public.booking_items item where item.booking_id=b.id and
  (item.status<>'expired' or not exists(select 1 from public.booking_inventory_reservations x where x.booking_id=b.id and x.booking_item_id=item.id and x.business_id=p_business)))
  then raise exception 'Inventory reservation details require review.'; end if;
 select coalesce(buffer_minutes,60) into buffer from public.booking_settings where business_id=p_business;
 buffer:=coalesce(buffer,60);
 -- Use the same physical-resource locks and overlap rules as new reservations.
 for r in select resource_inventory_item_id,sum(quantity) quantity,min(rental_starts_at) starts,max(rental_ends_at) ends
  from public.booking_inventory_reservations where booking_id=b.id and business_id=p_business
  group by resource_inventory_item_id order by resource_inventory_item_id loop
  perform pg_advisory_xact_lock(hashtextextended(r.resource_inventory_item_id::text,0));
  if not exists(select 1 from public.inventory_items where id=r.resource_inventory_item_id and business_id=p_business and active)
   then raise exception 'An inventory resource is no longer available.'; end if;
  if exists(select 1 from public.blocked_dates where inventory_item_id=r.resource_inventory_item_id and blocked_date between
    (r.starts at time zone coalesce((select timezone from public.booking_settings where business_id=p_business),'America/Phoenix'))::date and
    (r.ends at time zone coalesce((select timezone from public.booking_settings where business_id=p_business),'America/Phoenix'))::date)
   then raise exception 'An inventory resource is blocked for this period.'; end if;
  select coalesce(sum(x.quantity),0) into reserved from public.booking_inventory_reservations x
   join public.bookings other on other.id=x.booking_id
   where x.resource_inventory_item_id=r.resource_inventory_item_id and x.booking_id<>b.id
    and other.status in ('pending_payment','paid','confirmed')
    and x.rental_starts_at<r.ends+make_interval(mins=>buffer)
    and x.rental_ends_at+make_interval(mins=>buffer)>r.starts;
  if reserved+r.quantity>(select stock_quantity from public.inventory_items where id=r.resource_inventory_item_id)
   then raise exception 'Inventory is no longer available for this period.'; end if;
 end loop;
 for r in select * from public.discount_redemptions where booking_id=b.id and business_id=p_business and status='voided' loop
  perform public.reserve_discount_redemption(p_business,r.discount_id,r.customer_id,b.id,r.amount_discounted_cents);
  update public.discount_redemptions set status='pending',redeemed_at=null where id=r.id;
 end loop;
 update public.bookings set status='pending_payment',payment_request_expires_at=deadline,payment_request_never_expires=false where id=b.id;
 update public.booking_items set status='pending_payment' where booking_id=b.id and status='expired';
 update public.booking_manage_tokens set expires_at=deadline where booking_id=b.id and business_id=p_business
  and revoked_at is null and expires_at is not null;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,new_values)
 values(b.id,p_business,'staff','payment_request_revived',jsonb_build_object('actor_user_id',p_actor,'expires_at',deadline));
 return true;
end $$;
revoke all on function public.revive_expired_assisted_booking(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.revive_expired_assisted_booking(uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
