-- Restrict legacy privileged RPCs to their server-side callers.
-- Customer CRM resolution retains tenant-scoped authenticated access.
-- Permit the operational name columns needed by native booking detail.
revoke all on function public.add_public_themed_banners_to_booking(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.add_public_themed_banners_to_booking(uuid, jsonb, uuid) to service_role;
revoke all on function public.apply_customer_balance_payment(uuid, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.apply_customer_balance_payment(uuid, uuid, text, integer, text) to service_role;
revoke all on function public.capture_booking_equipment_cost(uuid) from public, anon, authenticated;
grant execute on function public.capture_booking_equipment_cost(uuid) to service_role;
revoke all on function public.create_inventory_block(uuid, date, text) from public, anon, authenticated;
grant execute on function public.create_inventory_block(uuid, date, text) to service_role;
revoke all on function public.create_public_booking_multi(uuid[], date, text, text, text, text, time without time zone, time without time zone, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_public_booking_multi(uuid[], date, text, text, text, text, time without time zone, time without time zone, text, text, text, text) to service_role;
revoke all on function public.estimate_booking_operating_costs(uuid, bigint) from public, anon, authenticated;
grant execute on function public.estimate_booking_operating_costs(uuid, bigint) to service_role;
revoke all on function public.expire_due_assisted_payment_requests(integer) from public, anon, authenticated;
grant execute on function public.expire_due_assisted_payment_requests(integer) to service_role;
revoke all on function public.mobile_push_preference_enabled(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mobile_push_preference_enabled(uuid, uuid, text) to service_role;
revoke all on function public.record_rental_stripe_payment(uuid, uuid, uuid, uuid, uuid, text, text, text, text, bigint, bigint, bigint, bigint, text, text, timestamp with time zone, text, text) from public, anon, authenticated;
grant execute on function public.record_rental_stripe_payment(uuid, uuid, uuid, uuid, uuid, text, text, text, text, bigint, bigint, bigint, bigint, text, text, timestamp with time zone, text, text) to service_role;
revoke all on function public.record_staff_booking_sms_consent(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.record_staff_booking_sms_consent(uuid, boolean, text, text) to service_role;
revoke all on function public.record_web_booking_sms_consent(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.record_web_booking_sms_consent(uuid, boolean, text, text) to service_role;
revoke all on function public.reserve_themed_banner(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_themed_banner(uuid, uuid, uuid) to service_role;
revoke all on function public.reserve_discount_redemption(uuid,uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.reserve_discount_redemption(uuid,uuid,uuid,uuid,integer) to service_role;
revoke all on function public.finalize_discount_redemption(uuid,uuid) from public, anon, authenticated;
grant execute on function public.finalize_discount_redemption(uuid,uuid) to service_role;

create or replace function public.resolve_canonical_customer_id(p_business_id uuid, p_customer_id uuid)
returns uuid language plpgsql stable security definer
set search_path = pg_catalog, public, pg_temp
as $function$
begin
  if auth.role() is distinct from 'service_role' and not coalesce(
    public.has_active_financial_identity() and
    (public.is_servonas_platform_admin() or public.has_business_role(p_business_id, array['owner','admin','manager'])),
    false
  ) then
    raise exception 'Customer access denied' using errcode = '42501';
  end if;
  return (
    with recursive chain(id, merged_into_customer_id, depth) as (
      select c.id, c.merged_into_customer_id, 0 from public.customers c
      where c.business_id = p_business_id and c.id = p_customer_id
      union all
      select c.id, c.merged_into_customer_id, chain.depth + 1
      from public.customers c join chain on c.id = chain.merged_into_customer_id
      where c.business_id = p_business_id and chain.depth < 64
    )
    select id from chain where merged_into_customer_id is null order by depth desc limit 1
  );
end
$function$;
revoke all on function public.resolve_canonical_customer_id(uuid,uuid) from public, anon, authenticated;
grant execute on function public.resolve_canonical_customer_id(uuid,uuid) to authenticated, service_role;

-- These columns contain operational labels. Prices and raw financial snapshots
-- retain their existing restricted column grants.
grant select (name_snapshot) on public.job_addons to authenticated;
grant select (name_snapshot) on public.booking_themed_banner_reservations to authenticated;
create policy jira127_native_addon_scope on public.job_addons
  as restrictive for select to authenticated using (
    public.has_active_financial_identity() and public.is_business_member(business_id) and
    (public.has_business_role(business_id, array['owner','admin','manager','staff'])
     or public.is_assigned_technician(business_id, job_id))
  );
create policy jira127_native_banner_scope on public.booking_themed_banner_reservations
  as restrictive for select to authenticated using (
    public.has_active_financial_identity() and public.is_business_member(business_id)
    and public.jira127_can_read_booking_items(booking_id)
  );
