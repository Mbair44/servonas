\set ON_ERROR_STOP on
set request.jwt.claim.sub='b0000000-0000-4000-8000-000000000016';
select public.provision_customer_onboarding('Acceptance Repair','external','starteracceptance1219') as repair_business \gset
-- Reproduce only the historical guided provisioning defect in this disposable DB.
update public.business_entitlements set entitlement_key='pilot',source='pilot',metadata='{"provisioned_by":"guided_onboarding"}'
 where business_id=:'repair_business' and status='active';
create table launch_test.other_entitlements as select to_jsonb(e) row from public.business_entitlements e
 where e.business_id<>:'repair_business';
