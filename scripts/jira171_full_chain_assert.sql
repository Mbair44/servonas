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
 if exists(select 1 from booking_confirmation_events) or exists(select 1 from booking_push_deliveries) then
  raise exception 'Migration unexpectedly backfilled booking events or deliveries';
 end if;
 if to_regprocedure('public.get_booking_notification_settings(uuid,uuid)') is null
 or to_regprocedure('public.set_booking_notification_settings(uuid,uuid,boolean,boolean,boolean)') is null
 or to_regprocedure('public.register_mobile_device(uuid,text,text)') is null
 or to_regprocedure('public.mobile_push_preference_enabled(uuid,uuid,text)') is null then
  raise exception 'Required booking or messaging RPC missing';
 end if;
 if not has_function_privilege('authenticated','public.set_booking_notification_settings(uuid,uuid,boolean,boolean,boolean)','execute')
 or has_function_privilege('anon','public.set_booking_notification_settings(uuid,uuid,boolean,boolean,boolean)','execute')
 or has_function_privilege('authenticated','public.booking_notification_workspace_role(uuid,uuid)','execute')
 or has_function_privilege('authenticated','public.expand_booking_push(integer)','execute') then
  raise exception 'Booking settings or worker grants invalid';
 end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname in ('get_booking_notification_settings','set_booking_notification_settings',
     'booking_notification_workspace_role','expand_booking_push','begin_booking_push','finish_booking_receipt')
   and not coalesce(p.proconfig @> array['search_path=public, pg_temp'],false)) then
  raise exception 'Booking function search path invalid';
 end if;
 if not (select relrowsecurity from pg_class where oid='public.booking_notification_settings'::regclass)
 or not (select relrowsecurity from pg_class where oid='public.booking_confirmation_events'::regclass)
 or has_table_privilege('authenticated','public.booking_notification_settings','select') then
  raise exception 'Booking settings or event RLS invalid';
 end if;
 if to_regclass('public.employee_mobile_notification_preferences') is null
 or to_regclass('public.mobile_device_registrations') is null then
  raise exception 'Existing notification infrastructure missing';
 end if;
 if to_regclass('public.booking_appointment_offers') is null
 or not (select relrowsecurity from pg_class where oid='public.booking_appointment_offers'::regclass)
 or has_table_privilege('authenticated','public.booking_appointment_offers','select')
 or has_function_privilege('authenticated','public.resolve_booking_appointment_offer(text,boolean)','execute')
 or not has_function_privilege('service_role','public.resolve_booking_appointment_offer(text,boolean)','execute')
 or to_regprocedure('public.get_booking_appointment_schedule(uuid,uuid)') is null then
  raise exception 'Appointment acceptance security or schema invalid';
 end if;
 raise notice 'Jira 171 full-chain schema checks passed';
end;$$;
