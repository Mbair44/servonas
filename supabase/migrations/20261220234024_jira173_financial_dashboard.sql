-- Add a mobile-only, owner/admin financial projection. Existing reporting
-- functions, grants, policies and calculations remain unchanged.
begin;

create function public.mobile_dashboard_financials(p_business_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
declare
 v_role text; v_tz text; v_today date; v_month date; v_summary jsonb;
 v_today_cash bigint; v_month_cash bigint; v_booked bigint; v_count bigint; v_incomplete boolean;
begin
 v_role := public.booking_notification_workspace_role(p_business_id,auth.uid());
 if auth.uid() is null or (v_role in ('owner','admin')) is not true then
  raise exception 'Financial dashboard denied' using errcode='42501';
 end if;
 select coalesce(timezone,'UTC') into v_tz from public.businesses where id=p_business_id and not is_deleted;
 if not found then raise exception 'Financial dashboard denied' using errcode='42501'; end if;
 v_today := (now() at time zone v_tz)::date;
 v_month := date_trunc('month',v_today::timestamp)::date;
 -- The existing reporting RPCs require a reporting membership. A business
 -- owner can exist without a matching membership. Keep those reports' access
 -- rules intact and return unavailable for that case.
 -- Reporting sums cents without currency grouping. Booking totals use USD.
 if not public.has_business_role(p_business_id,array['owner','admin','manager'])
    or exists(select 1 from public.payments where business_id=p_business_id
     and status in ('succeeded','partially_refunded','refunded') and upper(coalesce(currency,''))<>'USD')
    or exists(select 1 from public.invoices where business_id=p_business_id and not is_deleted
     and upper(coalesce(currency,''))<>'USD') then
  return jsonb_build_object('schemaVersion',1,'available',false,'timezone',v_tz,'asOfDate',v_today,
    'currency',null,'collectedTodayCents',null,'collectedMonthCents',null,'outstandingCents',null,
    'bookedMonthCents',null,'confirmedMonthCount',null,'upcoming30DayCents',null);
 end if;
 v_summary := public.sales_performance_summary(p_business_id,v_month,v_today);
 select coalesce(sum((d->>'cents')::bigint) filter(where (d->>'date')::date=v_today),0),
        coalesce(sum((d->>'cents')::bigint),0)
 into v_today_cash,v_month_cash from jsonb_array_elements(v_summary->'daily') d;
 select coalesce(sum(new_booked_cents+smart_upsell_cents),0),coalesce(sum(booking_count),0)
 into v_booked,v_count
 from public.sales_performance_booked_attribution(p_business_id,v_month,v_today);
 -- Match the reporting function's booking eligibility. Job soft deletion,
 -- job status and delivery/pickup operations do not cancel a booking.
 -- The legacy report also emits incomplete rows for canceled bookings;
 -- only eligible bookings can make the dashboard's base attribution incomplete.
 select exists(
   select 1 from public.bookings b
   join public.booking_amendments a on a.business_id=b.business_id and a.booking_id=b.id
   where b.business_id=p_business_id and b.status in ('confirmed','paid','completed')
     and b.created_at>=(v_month::timestamp at time zone v_tz)
     and b.created_at<((v_today+1)::timestamp at time zone v_tz)
     and a.status='applied' and not(a.pricing_snapshot?'smart_upsell_offer_id')
 ) or exists(
   -- Malformed accepted smart amounts are omitted by the reporting function.
   -- They affect the base booking or the separately dated smart increment.
   select 1 from public.booking_amendments a
   join public.smart_upsell_offers o on o.id::text=a.pricing_snapshot->>'smart_upsell_offer_id'
     and o.business_id=a.business_id and o.status='accepted'
   join public.bookings b on b.id=a.booking_id and b.business_id=a.business_id
   where a.business_id=p_business_id and a.status='applied' and a.applied_at is not null
     and ((a.old_totals->>'total_cents') is null or (a.new_totals->>'total_cents') is null
       or (a.old_totals->>'total_cents') !~ '^[0-9]+$' or (a.new_totals->>'total_cents') !~ '^[0-9]+$')
     and ((a.applied_at>=(v_month::timestamp at time zone v_tz)
       and a.applied_at<((v_today+1)::timestamp at time zone v_tz))
       or (b.status in ('confirmed','paid','completed')
         and b.created_at>=(v_month::timestamp at time zone v_tz)
         and b.created_at<((v_today+1)::timestamp at time zone v_tz)))
 ) into v_incomplete;
 return jsonb_build_object('schemaVersion',1,'available',true,'timezone',v_tz,'asOfDate',v_today,'currency','USD',
  'collectedTodayCents',v_today_cash,'collectedMonthCents',v_month_cash,
  'outstandingCents',(v_summary->>'outstandingCents')::bigint,
  'bookedMonthCents',case when not v_incomplete then v_booked else null end,
  'confirmedMonthCount',case when not v_incomplete then v_count else null end,
  'upcoming30DayCents',null);
end;
$$;
alter function public.mobile_dashboard_financials(uuid) owner to postgres;
revoke all on function public.mobile_dashboard_financials(uuid) from public,anon,authenticated;
grant execute on function public.mobile_dashboard_financials(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
