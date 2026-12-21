\set ON_ERROR_STOP on
-- Run only after the disposable Supabase migration rehearsal.
create schema p0_feature_test;
create table p0_feature_test.assertions(label text primary key);
create function p0_feature_test.ok(v boolean,label text) returns void language plpgsql as $$
begin
 if v is distinct from true then raise exception 'Failed: %',label; end if;
 insert into p0_feature_test.assertions values(label);
end $$;
insert into public.businesses(id,name,slug) values
 ('a0000000-0000-4000-8000-000000000201','Tier test Starter','tier-native-starter'),
 ('a0000000-0000-4000-8000-000000000202','Tier test Growth','tier-native-growth'),
 ('a0000000-0000-4000-8000-000000000203','Tier test Pilot','tier-native-pilot');
insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata,starts_at) values
 ('a0000000-0000-4000-8000-000000000201','starter','active','system','{"provisioned_by":"self_service"}','2020-01-01'),
 ('a0000000-0000-4000-8000-000000000202','growth','active','manual','{}','2020-01-01'),
 ('a0000000-0000-4000-8000-000000000203','pilot','active','pilot','{}','2020-01-01');
select p0_feature_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000201')='starter','starter without pricing profile');
select p0_feature_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000202')='growth','manual growth');
select p0_feature_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000203')='pilot','pilot preserved');
select p0_feature_test.ok(not has_function_privilege('authenticated','public.p0_effective_entitlement_plan(uuid)','execute')
 and not has_function_privilege('anon','public.claim_manual_booking_allowance(uuid,text,uuid)','execute')
 and has_function_privilege('service_role','public.claim_manual_booking_allowance(uuid,text,uuid)','execute'),'effective function privileges');
select p0_feature_test.ok(not has_table_privilege('authenticated','public.customer_sms_consents','insert')
 and not has_table_privilege('authenticated','public.customer_sms_consents','update'),'consent ledger protected');
select p0_feature_test.ok((select bool_and(prosecdef and array_to_string(proconfig,',') like '%search_path=%') from pg_proc
 where oid in ('public.p0_effective_entitlement_plan(uuid)'::regprocedure,'public.claim_manual_booking_allowance(uuid,text,uuid)'::regprocedure,
 'public.record_entitlement_access_denied(uuid,text,text)'::regprocedure)),'secure definer functions');
select p0_feature_test.ok(not public.website_visual_template_allowed('a0000000-0000-4000-8000-000000000201','wb_signature')
 and public.website_visual_template_allowed('a0000000-0000-4000-8000-000000000201','wb_modern')
 and public.website_visual_template_allowed('a0000000-0000-4000-8000-000000000202','wb_signature'),'template tiers');
do $$ begin
 begin
  insert into public.business_smart_upsell_settings(business_id) values('a0000000-0000-4000-8000-000000000201');
  raise exception 'starter unexpectedly wrote smart settings';
 exception when insufficient_privilege then null; end;
end $$;
select p0_feature_test.ok(true,'starter direct write denied');
