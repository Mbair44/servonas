-- Separate proposal for approval. This file is outside the migration directory.
-- Window: 30 business-local calendar days, including today. Rental bookings only.
-- Booking totals already include applied amendments. Invoices are never added.
create function public.proposed_mobile_upcoming_booking_value(p_business_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
declare v_tz text; v_today date; v_start timestamptz; v_end timestamptz; v_value bigint; v_missing bigint;
begin
 if (auth.uid() is not null and public.booking_notification_workspace_role(p_business_id,auth.uid()) in ('owner','admin')) is not true then
  raise exception 'Financial dashboard denied' using errcode='42501';
 end if;
 select coalesce(timezone,'UTC') into v_tz from public.businesses where id=p_business_id and not is_deleted;
 if not found then raise exception 'Financial dashboard denied' using errcode='42501'; end if;
 v_today := (now() at time zone v_tz)::date;
 v_start := v_today::timestamp at time zone v_tz;
 v_end := (v_today+30)::timestamp at time zone v_tz;
 if exists(select 1 from public.payments where business_id=p_business_id
    and status in ('succeeded','partially_refunded','refunded') and upper(coalesce(currency,''))<>'USD')
    or exists(select 1 from public.invoices where business_id=p_business_id and not is_deleted
      and upper(coalesce(currency,''))<>'USD') then
  return jsonb_build_object('schemaVersion',1,'currency',null,'valueCents',null,'fromDate',v_today,'untilDate',v_today+30);
 end if;
 select sum(b.total_cents),count(*) filter(where b.total_cents is null or b.total_cents<0)
 into v_value,v_missing
 from public.bookings b where b.business_id=p_business_id
   and b.status in ('confirmed','paid') and b.rental_starts_at>=v_start and b.rental_starts_at<v_end
   and not exists(select 1 from public.jobs j where j.business_id=p_business_id and j.id=b.job_id
     and (j.is_deleted or j.status='canceled'));
 return jsonb_build_object('schemaVersion',1,'currency','USD','valueCents',
  case when v_missing>0 then null else coalesce(v_value,0) end,'fromDate',v_today,'untilDate',v_today+30);
end;
$$;
alter function public.proposed_mobile_upcoming_booking_value(uuid) owner to postgres;
revoke all on function public.proposed_mobile_upcoming_booking_value(uuid) from public,anon,authenticated;
grant execute on function public.proposed_mobile_upcoming_booking_value(uuid) to authenticated;
