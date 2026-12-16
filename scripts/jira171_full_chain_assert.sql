-- Run against the disposable, fully migrated CI database only.
do $$ begin
 if to_regclass('public.booking_push_deliveries') is null
 or to_regprocedure('public.begin_booking_push(uuid,text,uuid)') is null
 or to_regprocedure('public.confirm_legacy_rental_booking(uuid,uuid,jsonb)') is null then
  raise exception 'Jira 171 migration chain incomplete';
 end if;
 if exists(select 1 from booking_notification_control where enabled) then raise exception 'Delivery unexpectedly enabled'; end if;
 if has_function_privilege('authenticated','public.begin_booking_push(uuid,text,uuid)','execute')
 or has_function_privilege('anon','public.begin_booking_push(uuid,text,uuid)','execute')
 or not has_function_privilege('service_role','public.begin_booking_push(uuid,text,uuid)','execute') then
  raise exception 'Booking dispatch privileges invalid';
 end if;
 if not (select relrowsecurity from pg_class where oid='public.booking_push_deliveries'::regclass) then
  raise exception 'Delivery RLS disabled';
 end if;
 raise notice 'Jira 171 full-chain schema checks passed';
end;$$;
