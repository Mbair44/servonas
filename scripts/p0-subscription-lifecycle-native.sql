\set ON_ERROR_STOP on
-- Runs only against the disposable Supabase chain after Phase C assertions.
insert into public.businesses(id,name,slug) values
 ('a0000000-0000-4000-8000-000000000501','Lifecycle customer','lifecycle-customer'),
 ('a0000000-0000-4000-8000-000000000502','Lifecycle trial','lifecycle-trial'),
 ('a0000000-0000-4000-8000-000000000503','Expired pilot','lifecycle-expired-pilot'),
 ('a0000000-0000-4000-8000-000000000504','Permanent pilot','lifecycle-permanent-pilot'),
 ('a0000000-0000-4000-8000-000000000505','Internal pilot','lifecycle-internal-pilot');
insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata,starts_at,ends_at) values
 ('a0000000-0000-4000-8000-000000000501','starter','active','system','{"provisioned_by":"self_service"}','2020-01-01',null),
 ('a0000000-0000-4000-8000-000000000502','starter','active','system','{"provisioned_by":"self_service"}','2020-01-01',null),
 ('a0000000-0000-4000-8000-000000000503','pilot','active','pilot','{}','2020-01-01','2020-02-01'),
 ('a0000000-0000-4000-8000-000000000504','pilot','active','pilot','{}','2020-01-01',null),
 ('a0000000-0000-4000-8000-000000000505','pilot','active','pilot','{}','2020-01-01','2020-02-01');
insert into public.platform_business_owner_setups(business_id,owner_email,customer_type)
 values('a0000000-0000-4000-8000-000000000505','internal-lifecycle@example.com','standard');
update public.platform_business_owner_setups set customer_type='internal_test' where business_id='a0000000-0000-4000-8000-000000000505';
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000503')='starter','expired pilot falls back');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000504')='pilot','permanent pilot preserved');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000505') is null,'expired internal pilot not converted');
select p0_access_test.ok((select status='active' and entitlement_key='pilot' from public.business_entitlements
 where business_id='a0000000-0000-4000-8000-000000000503'),'fallback leaves historical grant unchanged');
insert into public.servonas_subscription_plan_prices(stripe_price_id,plan_key,active) values
 ('price_lifecycle_g','growth',true),('price_lifecycle_s','scale',true);
insert into public.business_platform_subscriptions(business_id,stripe_customer_id,stripe_checkout_session_id,status) values
 ('a0000000-0000-4000-8000-000000000501','cus_lifecycle','cs_lifecycle','checkout_pending'),
 ('a0000000-0000-4000-8000-000000000502','cus_trial','cs_trial','checkout_pending');
insert into public.subscription_checkout_attempts(business_id,state,session_id,plan_key,payload) values
 ('a0000000-0000-4000-8000-000000000501','open','cs_lifecycle','growth','{"priceId":"price_lifecycle_g"}'),
 ('a0000000-0000-4000-8000-000000000502','open','cs_trial','growth','{"priceId":"price_lifecycle_g","trialDays":30}');
select p0_access_test.denied($q$select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',0,
 '{"subscription":"sub_lifecycle","customer":"cus_lifecycle","price":"price_lifecycle_g","status":"active","session":"cs_lifecycle","paidVerified":false}')$q$,'42501','lifecycle unpaid initial denied');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',0,
 '{"subscription":"sub_lifecycle","customer":"cus_lifecycle","price":"price_lifecycle_g","status":"active","session":"cs_lifecycle","paidVerified":true}');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000501')='growth','starter to growth');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',1,
 '{"subscription":"sub_lifecycle","customer":"cus_lifecycle","price":"price_lifecycle_s","status":"active","paidVerified":true}');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000501')='scale','growth to scale');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',2,
 '{"subscription":"sub_lifecycle","customer":"cus_lifecycle","price":"price_lifecycle_g","status":"active","paidVerified":true,"cancelAtPeriodEnd":true}');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000501')='growth'
 and (select cancel_at_period_end from public.business_platform_subscriptions where business_id='a0000000-0000-4000-8000-000000000501'),'downgrade and scheduled cancellation');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',3,
 '{"subscription":"sub_lifecycle","customer":"cus_lifecycle","price":"price_lifecycle_g","status":"active","paidVerified":true,"cancelAtPeriodEnd":false}');
select p0_access_test.ok((select not cancel_at_period_end from public.business_platform_subscriptions where business_id='a0000000-0000-4000-8000-000000000501'),'cancellation reversed');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',4,
 '{"subscription":"sub_lifecycle","customer":"cus_lifecycle","price":"price_lifecycle_g","status":"past_due"}');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000501')='growth'
 and (select grace_period_ends_at-ends_at=interval '7 days' from public.business_entitlements where business_id='a0000000-0000-4000-8000-000000000501' and status='grace_period'),'failed renewal grace');
update public.business_entitlements set starts_at=now()-interval '20 days',ends_at=now()-interval '8 days',
 grace_period_ends_at=now()-interval '1 day' where business_id='a0000000-0000-4000-8000-000000000501' and status='grace_period';
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000501')='starter','grace expiry falls back');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',5,
 '{"subscription":"sub_lifecycle","customer":"cus_lifecycle","price":"price_lifecycle_g","status":"active","paidVerified":true}');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000501')='growth','payment recovery');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',6,
 '{"subscription":"sub_lifecycle","customer":"cus_lifecycle","price":"price_lifecycle_g","status":"canceled"}');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000501')='starter','cancellation restores starter');
-- A new checkout after cancellation can revisit a historical paid tier.
update public.business_platform_subscriptions set stripe_subscription_id=null,stripe_price_id=null,
 stripe_checkout_session_id='cs_lifecycle2',status='checkout_pending',reconciliation_version=8
 where business_id='a0000000-0000-4000-8000-000000000501';
update public.subscription_checkout_attempts set session_id='cs_lifecycle2',state='open',
 plan_key='growth',payload='{"priceId":"price_lifecycle_g"}' where business_id='a0000000-0000-4000-8000-000000000501';
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',8,
 '{"subscription":"sub_lifecycle2","customer":"cus_lifecycle","price":"price_lifecycle_g","status":"active","session":"cs_lifecycle2","paidVerified":true}');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000501')='growth','repeat subscription reuses historical tier');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000502',0,
 jsonb_build_object('subscription','sub_trial','customer','cus_trial','price','price_lifecycle_g','status','trialing',
 'session','cs_trial','trialVerified',true,'trialEnd',now()+interval '30 days'));
select p0_access_test.ok((select ends_at is not null from public.business_entitlements
 where business_id='a0000000-0000-4000-8000-000000000502' and source='billing_sync'),'trial has expiry');
update public.business_platform_subscriptions set trial_ends_at=now()-interval '1 day'
 where business_id='a0000000-0000-4000-8000-000000000502';
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000502')='starter','trial expiry fails to starter');
select p0_access_test.denied($q$select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000502',1,
 '{"subscription":"sub_trial","customer":"cus_trial","price":"price_lifecycle_g","status":"trialing","session":"cs_trial","trialVerified":true,"trialEnd":"2020-01-01"}')$q$,'42501','expired trial cannot be extended by replay');
-- An injected audit failure must roll back the plan, profile and version together.
create function p0_access_test.fail_lifecycle_audit() returns trigger language plpgsql as $$
begin
 if new.business_id='a0000000-0000-4000-8000-000000000501' then
  raise exception 'injected lifecycle failure' using errcode='P0001';
 end if;
 return new;
end $$;
create trigger fail_lifecycle_audit before insert on public.business_entitlement_audit_events
 for each row execute function p0_access_test.fail_lifecycle_audit();
select p0_access_test.denied($q$select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000501',9,
 '{"subscription":"sub_lifecycle2","customer":"cus_lifecycle","price":"price_lifecycle_s","status":"active","paidVerified":true}')$q$,'P0001','lifecycle audit failure');
drop trigger fail_lifecycle_audit on public.business_entitlement_audit_events;
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000501')='growth'
 and (select reconciliation_version=9 and plan_key='growth' from public.business_platform_subscriptions where business_id='a0000000-0000-4000-8000-000000000501'),
 'failed lifecycle transaction fully rolled back');
insert into public.businesses(id,name,slug) values('a0000000-0000-4000-8000-000000000506','Lifecycle race','lifecycle-race');
insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata)
 values('a0000000-0000-4000-8000-000000000506','starter','active','system','{"provisioned_by":"self_service"}');
insert into public.business_platform_subscriptions(business_id,stripe_customer_id,stripe_checkout_session_id,status)
 values('a0000000-0000-4000-8000-000000000506','cus_lifecycle_race','cs_lifecycle_race','checkout_pending');
insert into public.subscription_checkout_attempts(business_id,state,session_id,plan_key,payload)
 values('a0000000-0000-4000-8000-000000000506','open','cs_lifecycle_race','growth','{"priceId":"price_lifecycle_g"}');
