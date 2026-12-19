\set ON_ERROR_STOP on
select launch_test.ok((select count(*)=1 from public.business_entitlements e join public.businesses b on b.id=e.business_id
 where b.slug='starteracceptance1219' and e.entitlement_key='starter' and e.status='active'
 and e.source='system' and e.metadata->>'provisioned_by'='self_service'),'repair active starter');
select launch_test.ok((select count(*)=2 from public.business_entitlement_audit_events a join public.businesses b on b.id=a.business_id
 where b.slug='starteracceptance1219' and a.metadata->>'remediation'='starter_acceptance'),'repair replay has one audit pair');
select launch_test.ok(not exists(select 1 from launch_test.other_entitlements old where not exists
 (select 1 from public.business_entitlements e where to_jsonb(e)=old.row)),'repair leaves other tenants unchanged');
select count(*) as total_native_assertions from launch_test.assertions;
