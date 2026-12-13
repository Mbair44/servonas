-- Jira #39 Phase 5: shared booking financial-operation lock domain.
begin;

create or replace function public.lock_booking_financial_operations(p_business_id uuid,p_booking_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role() not in ('service_role','authenticated') then raise exception 'Financial operation lock requires an authenticated backend' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('booking-financial:'||p_business_id::text||':'||p_booking_id::text,381));
 perform 1 from public.bookings where id=p_booking_id and business_id=p_business_id for update;
 if not found then raise exception 'Booking is unavailable for financial operation' using errcode='23503'; end if;
end $$;

revoke all on function public.lock_booking_financial_operations(uuid,uuid) from public,anon,authenticated;
grant execute on function public.lock_booking_financial_operations(uuid,uuid) to service_role;
commit;
