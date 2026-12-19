\set ON_ERROR_STOP on
set request.jwt.claim.sub='b0000000-0000-4000-8000-000000000011';
select launch_test.ok(public.provision_customer_onboarding('Native Launch','new','other-slug')=:'business'::uuid,
 'retry preserves workspace');
select launch_test.ok((select count(*)=1 from public.businesses where owner_user_id=auth.uid())
 and (select count(*)=1 from public.business_members where user_id=auth.uid() and business_id=:'business' and role='owner')
 and (select count(*)=1 from public.business_entitlements where business_id=:'business' and status='active'
  and entitlement_key='starter' and source='system' and metadata->>'provisioned_by'='self_service')
 and (select count(*)=1 from public.customer_onboarding where business_id=:'business'),
 'concurrent provisioning has one owner entitlement and onboarding');
select launch_test.ok((select slug='starter-acceptance-1219' from public.businesses where id=:'business'),
 'hyphenated slug retained');
select launch_test.ok(not exists(select 1 from public.business_entitlements where business_id=:'business' and entitlement_key='pilot'),
 'canonical setup never assigns pilot');
select launch_test.ok((select count(*)=10 from public.manual_booking_usage_ledger
 where business_id=:'business' and state='reserved' and origin='staff_manual'),'ten concurrent manual slots');
select launch_test.ok((select not allowed and reason='limit_reached' from public.claim_manual_booking_allowance(
 :'business','overflow',auth.uid())),'manual overflow denied');
select request_key as retry_key from public.manual_booking_usage_ledger where business_id=:'business' limit 1 \gset
select launch_test.ok((select allowed and reason='idempotent' from public.claim_manual_booking_allowance(
 :'business',:'retry_key',auth.uid())),'manual retry idempotent');
set request.jwt.claim.sub='b0000000-0000-4000-8000-000000000012';
select launch_test.denied(format('select public.provision_customer_onboarding(%L,%L,%L)','Other','new','starter-acceptance-1219'),
 'duplicate slug rolls back','23505');
select launch_test.ok(not exists(select 1 from public.businesses where owner_user_id=auth.uid()),'collision left no business');
set request.jwt.claim.sub='b0000000-0000-4000-8000-000000000017';
select (public.create_website_first_workspace('Website Fixture','website-fixture','untrusted@example.invalid',
 '4805550123','Mesa','AZ','','',array['Rental'],'event-party-rentals-website',null,'existing_domain','example.invalid')).id as website_business \gset
select launch_test.ok((select email='launch-website@example.invalid' from public.businesses where id=:'website_business')
 and (select count(*)=1 from public.business_entitlements where business_id=:'website_business' and entitlement_key='starter' and status='active'),
 'verified website setup uses trusted email and starter');
select launch_test.ok((public.create_website_first_workspace('Website Fixture','website-fixture','untrusted@example.invalid',
 '4805550123','Mesa','AZ','','',array['Rental'],'event-party-rentals-website',null,'existing_domain','example.invalid')).id=:'website_business'::uuid,
 'website retry returns same workspace');
set request.jwt.claim.sub='b0000000-0000-4000-8000-000000000012';
-- Non-admin cannot create administrative workspaces.
select launch_test.denied($q$select public.admin_create_business_setup(
 p_name=>'Bad',p_slug=>'bad',p_owner_email=>'bad@example.invalid',p_owner_first_name=>'A',p_owner_last_name=>'B',
 p_owner_phone=>null,p_business_email=>null,p_business_phone=>null,p_website_url=>null,
 p_city=>null,p_state=>null,p_postal_code=>null,p_service_area=>null,p_timezone=>null,p_industry=>null,
 p_customer_type=>'internal_test',p_internal_admin_notes=>null,p_created_by=>auth.uid())$q$,'non-admin creation denied');
update public.secure_foundation_rollout_control set paused=true where id=true;
set request.jwt.claim.sub='17100000-0000-4000-8000-000000000001';
select id as admin_business from public.admin_create_business_setup(
 p_name=>'Admin Fixture',p_slug=>'launch-admin-fixture',p_owner_email=>'admin-owner@example.invalid',p_owner_first_name=>'A',p_owner_last_name=>'B',
 p_owner_phone=>null,p_business_email=>null,p_business_phone=>null,p_website_url=>null,
 p_city=>null,p_state=>null,p_postal_code=>null,p_service_area=>null,p_timezone=>null,p_industry=>null,
 p_customer_type=>'internal_test',p_internal_admin_notes=>null,p_created_by=>auth.uid()) \gset
select launch_test.ok(exists(select 1 from public.platform_business_owner_setups where business_id=:'admin_business'
 and customer_type='internal_test') and exists(select 1 from public.business_entitlements where business_id=:'admin_business'
 and entitlement_key='pilot' and status='active'),'authorized administrative creation remains available while paused');
select launch_test.ok(not exists(select 1 from launch_test.existing_members old where not exists
 (select 1 from public.business_members m where to_jsonb(m)=old.row))
 and not exists(select 1 from launch_test.existing_entitlements old where not exists
 (select 1 from public.business_entitlements e where to_jsonb(e)=old.row)),'existing memberships and entitlements preserved');
update public.secure_foundation_rollout_control set paused=false where id=true;
select count(*) as native_assertions from launch_test.assertions;
