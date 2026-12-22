\set ON_ERROR_STOP on
insert into auth.users(id,email,email_confirmed_at) values
 ('a0000000-0000-4000-8000-000000000601','commercial-owner@example.com',now());
insert into public.businesses(id,name,slug,owner_user_id) values
 ('a0000000-0000-4000-8000-000000000601','Commercial one','commercial-one','a0000000-0000-4000-8000-000000000601'),
 ('a0000000-0000-4000-8000-000000000602','Commercial two','commercial-two','a0000000-0000-4000-8000-000000000601'),
 ('a0000000-0000-4000-8000-000000000603','Commercial race','commercial-race',null);
insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata) values
 ('a0000000-0000-4000-8000-000000000601','starter','active','system','{"provisioned_by":"self_service"}'),
 ('a0000000-0000-4000-8000-000000000603','starter','active','system','{"provisioned_by":"self_service"}');
select p0_access_test.ok((select plan_key='starter' and rollout_enabled and billing_anchor_at is not null
 from public.business_pricing_profiles where business_id='a0000000-0000-4000-8000-000000000601'),'starter fee anchor initialized');
select p0_access_test.ok(public.p0_reserve_subscription_trial('a0000000-0000-4000-8000-000000000601'),'first trial reserved');
select p0_access_test.ok(not public.p0_reserve_subscription_trial('a0000000-0000-4000-8000-000000000602'),'second workspace trial denied');
select p0_access_test.ok(public.p0_reserve_subscription_trial('a0000000-0000-4000-8000-000000000601'),'same trial retry');
select p0_access_test.ok(not has_function_privilege('authenticated','public.p0_reserve_subscription_trial(uuid)','execute')
 and not has_table_privilege('authenticated','public.platform_billing_notifications','insert'),'commercial ACL');
select p0_access_test.ok((select cycle_starts_at='2027-02-28 12:00Z'::timestamptz and cycle_ends_at='2027-03-31 12:00Z'::timestamptz
 from public.pricing_billing_cycle_bounds('2027-01-31 12:00Z','2027-03-01 12:00Z')),'month end anchor');
do $$
declare bounds record; r record; b uuid:='a0000000-0000-4000-8000-000000000601';
begin
 select * into bounds from public.pricing_billing_cycle_bounds((select billing_anchor_at from public.business_pricing_profiles where business_id=b),now());
 select * into r from public.reserve_platform_fee(b,bounds.cycle_starts_at,bounds.cycle_ends_at,'large',326667,now()+interval '1 hour');
 perform p0_access_test.ok(r.fee_cents=9800,'initial 98 dollars');
 perform public.finalize_platform_fee_reservation(r.reservation_id,'pi_large','ch_large','fee_large',9800,'capture_large');
 select * into r from public.reserve_platform_fee(b,bounds.cycle_starts_at,bounds.cycle_ends_at,'cross',10000,now()+interval '1 hour');
 perform p0_access_test.ok(r.fee_cents=100,'cross cap one dollar');
 perform public.finalize_platform_fee_reservation(r.reservation_id,'pi_cross','ch_cross','fee_cross',100,'capture_cross');
 select * into r from public.reserve_platform_fee(b,bounds.cycle_starts_at,bounds.cycle_ends_at,'after',10000,now()+interval '1 hour');
 perform p0_access_test.ok(r.fee_cents=0,'after cap zero');
 perform public.finalize_platform_fee_reservation(r.reservation_id,'pi_after','ch_after',null,0,'capture_after');
 perform public.finalize_platform_fee_reservation(r.reservation_id,'pi_after','ch_after',null,0,'capture_after');
 perform p0_access_test.ok((select captured_cents=9900 and reserved_cents=0 from public.platform_fee_cycles where business_id=b),'cap and idempotent capture');
end $$;
select p0_access_test.denied($q$select * from public.reserve_platform_fee('a0000000-0000-4000-8000-000000000601',
 (select cycle_starts_at from public.platform_fee_cycles where business_id='a0000000-0000-4000-8000-000000000601'),
 (select cycle_ends_at from public.platform_fee_cycles where business_id='a0000000-0000-4000-8000-000000000601'),
 'after',20000,now()+interval '1 hour')$q$,'P0001','conflicting fee retry denied');
insert into public.business_platform_subscriptions(business_id,status,stripe_subscription_id,trial_ends_at)
 values('a0000000-0000-4000-8000-000000000601','checkout_pending','sub_commercial',null);
update public.business_platform_subscriptions set status='trialing',trial_ends_at=now()+interval '7 days'
 where business_id='a0000000-0000-4000-8000-000000000601';
select p0_access_test.ok((select state='used' from public.platform_subscription_trial_claims where owner_user_id='a0000000-0000-4000-8000-000000000601'),'trial consumed');
select public.p0_enqueue_billing_reminders();
select public.p0_enqueue_billing_reminders();
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
select p0_access_test.ok((select count(*)=1 from public.platform_billing_notifications where event_key like 'sub_commercial:trial-%:7'),'trial reminder deduplicated');
update public.business_platform_subscriptions set status='past_due' where business_id='a0000000-0000-4000-8000-000000000601';
update public.business_platform_subscriptions set status='past_due' where business_id='a0000000-0000-4000-8000-000000000601';
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
select p0_access_test.ok((select count(*)=1 from public.platform_billing_notifications where business_id='a0000000-0000-4000-8000-000000000601' and audience='customer' and kind='payment_failed'),'failed notice deduplicated');
update public.business_platform_subscriptions set status='canceled' where business_id='a0000000-0000-4000-8000-000000000601';
select public.p0_recover_billing_notice_intents(now()-interval '1 day');
select public.p0_project_billing_notice_intents();
select p0_access_test.ok((select count(*)=1 from public.platform_billing_notifications where event_key='sub_commercial:ended'),'cancellation notice');
