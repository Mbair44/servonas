-- MANUAL ONLY. Not a migration. Requires separate owner approval.
-- Supply psql variables business_id, owner_email, operator and reason.
-- Run first in a disposable environment. No subscription or pricing changes.
\set ON_ERROR_STOP on
begin;
select set_config('remediation.business_id', :'business_id', true);
select set_config('remediation.owner_email', :'owner_email', true);
select set_config('remediation.operator', :'operator', true);
select set_config('remediation.reason', :'reason', true);
do $$
declare
 b public.businesses; e public.business_entitlements; s uuid;
begin
 if nullif(current_setting('remediation.operator'),'') is null or nullif(current_setting('remediation.reason'),'') is null then
  raise exception 'Operator and approval reason required';
 end if;
 select * into strict b from public.businesses where id=current_setting('remediation.business_id')::uuid
  and slug='starteracceptance1219' and is_deleted=false for update;
 if not exists(select 1 from auth.users where id=b.owner_user_id and email_confirmed_at is not null
  and lower(email)=lower(current_setting('remediation.owner_email')))
  or not exists(select 1 from public.business_members where business_id=b.id and user_id=b.owner_user_id and role='owner')
  or (select count(*) from public.business_members where business_id=b.id and role='owner')<>1
  or exists(select 1 from public.business_pricing_profiles where business_id=b.id)
  or exists(select 1 from public.business_platform_subscriptions where business_id=b.id) then
  raise exception 'Unexpected ownership or billing state';
 end if;
 select * into strict e from public.business_entitlements where business_id=b.id and status in ('active','scheduled','grace_period') for update;
 if e.entitlement_key='starter' and e.source='system' and e.metadata->>'provisioned_by'='self_service'
  and exists(select 1 from public.business_entitlement_audit_events a where a.business_id=b.id
   and a.entitlement_id=e.id and a.event_type='provisioned' and a.metadata->>'remediation'='starter_acceptance') then
  return;
 end if;
 if e.entitlement_key<>'pilot' or e.source<>'pilot' or e.metadata->>'provisioned_by' is distinct from 'guided_onboarding' then
  raise exception 'Unexpected entitlement';
 end if;
 update public.business_entitlements set status='superseded',version=version+1,updated_at=now() where id=e.id;
 insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata,created_by,updated_by)
 values(b.id,'starter','active','system','{"provisioned_by":"self_service"}',null,null) returning id into s;
 update public.business_entitlements set superseded_by_entitlement_id=s where id=e.id;
 insert into public.business_entitlement_audit_events(business_id,entitlement_id,event_type,actor_user_id,entitlement_key,status,metadata)
 values(b.id,e.id,'superseded',null,'pilot','superseded',jsonb_build_object('remediation','starter_acceptance','reason',current_setting('remediation.reason'),'operator',current_setting('remediation.operator'))),
 (b.id,s,'provisioned',null,'starter','active',jsonb_build_object('remediation','starter_acceptance','provisioned_by','self_service','reason',current_setting('remediation.reason'),'operator',current_setting('remediation.operator')));
end $$;
-- Deliberately default to rollback. A separately approved operator must review
-- and explicitly replace this with COMMIT in the approved execution copy.
rollback;
