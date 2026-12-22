\set ON_ERROR_STOP on
-- The lifecycle harness has already left this isolated business on Growth.
create trigger p0_notice_test_fail before insert on public.platform_billing_notifications
 for each row execute function p0_notice_test.fail_insert();
create trigger p0_notice_intent_fail before insert on public.platform_billing_notice_intents
 for each row execute function p0_notice_test.fail_insert();
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',9,
 '{"subscription":"sub_lifecycle2","customer":"cus_lifecycle","price":"price_lifecycle_s","status":"active","paidVerified":true}');
select p0_notice_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000501')='scale'
 and (select plan_key='scale' from public.business_pricing_profiles where business_id='a0000000-0000-4000-8000-000000000501'),
 'verified entitlement and pricing commit despite notification failure');
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select p0_notice_test.ok((select billing_notice_events ? 'sub_lifecycle2:plan:10' from public.business_platform_subscriptions
 where business_id='a0000000-0000-4000-8000-000000000501'),'plan transition retained through intent failure');
drop trigger p0_notice_intent_fail on public.platform_billing_notice_intents;
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
select p0_notice_test.ok(exists(select 1 from public.platform_billing_notice_intents where event_key='sub_lifecycle2:plan:10'),
 'verified plan transition recovered');
drop trigger p0_notice_test_fail on public.platform_billing_notifications;
select public.p0_project_billing_notice_intents();
select p0_notice_test.ok(exists(select 1 from public.platform_billing_notifications where event_key='sub_lifecycle2:plan:10'),
 'recovered plan notification projected');
-- Current messaging role policy and the consolidated tier gate both apply.
insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata) values
 ('a0000000-0000-4000-8000-000000000701','starter','active','system','{"provisioned_by":"self_service"}'),
 ('a0000000-0000-4000-8000-000000000702','growth','active','system','{}');
begin;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000701',true);
select p0_notice_test.ok(not public.can_access_customer_messaging('a0000000-0000-4000-8000-000000000701'),'Starter messaging denied');
select p0_notice_test.ok(public.can_access_customer_messaging('a0000000-0000-4000-8000-000000000702'),'Growth messaging allowed for owner');
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000799',true);
select p0_notice_test.ok(not public.can_access_customer_messaging('a0000000-0000-4000-8000-000000000702'),'foreign messaging denied');
commit;
