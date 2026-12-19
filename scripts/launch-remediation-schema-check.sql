-- Run only against the disposable Supabase stack after the complete migration chain.
do $$
declare f regprocedure;
begin
 if to_regprocedure('public.ensure_internal_test_entitlement(uuid,text)') is null
  or to_regprocedure('public.activate_admin_created_business_owner(uuid,uuid,text)') is null
  or to_regprocedure('public.claim_manual_booking_allowance(uuid,text,uuid)') is null then
  raise exception 'Launch remediation functions missing';
 end if;
 foreach f in array array[
  'public.ensure_internal_test_entitlement(uuid,text)'::regprocedure,
  'public.activate_admin_created_business_owner(uuid,uuid,text)'::regprocedure,
  'public.claim_manual_booking_allowance(uuid,text,uuid)'::regprocedure
 ] loop
  if not exists(select 1 from pg_proc where oid=f and prosecdef and proconfig @> array['search_path=""']) then
   raise exception 'Unsafe function configuration: %',f;
  end if;
  if has_function_privilege('anon',f,'execute') then raise exception 'Anonymous execution: %',f; end if;
 end loop;
 if has_function_privilege('authenticated','public.activate_admin_created_business_owner(uuid,uuid,text)','execute')
  or has_function_privilege('authenticated','public.claim_manual_booking_allowance(uuid,text,uuid)','execute')
  or not has_function_privilege('authenticated','public.ensure_internal_test_entitlement(uuid,text)','execute')
  or not has_function_privilege('service_role','public.claim_manual_booking_allowance(uuid,text,uuid)','execute') then
  raise exception 'Unexpected RPC grants';
 end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.platform_business_owner_setups'::regclass
  and tgname='initialize_internal_test_entitlement' and not tgisinternal and tgenabled='O') then
  raise exception 'Internal entitlement trigger missing';
 end if;
 if not exists(select 1 from pg_class where oid='public.manual_booking_usage_ledger'::regclass and relrowsecurity)
  or not exists(select 1 from pg_class where oid='public.business_entitlements'::regclass and relrowsecurity) then
  raise exception 'Tenant RLS disabled';
 end if;
 -- Online checkout must not acquire a staff allowance through a booking trigger.
 if exists(select 1 from pg_trigger t join pg_proc p on p.oid=t.tgfoid
  where t.tgrelid='public.bookings'::regclass and not t.tgisinternal
   and pg_get_functiondef(p.oid) ~ 'claim_manual_booking_allowance|manual_booking_usage_ledger') then
  raise exception 'Booking trigger references manual allowance';
 end if;
end $$;
select 'Launch remediation effective schema checks passed' as result;
