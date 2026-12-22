\set ON_ERROR_STOP on
create schema p0_access_test;
create table p0_access_test.assertions(label text primary key);
create function p0_access_test.ok(v boolean,l text) returns void language plpgsql as $$
begin if v is distinct from true then raise exception 'Failed: %',l; end if;
 insert into p0_access_test.assertions values(l); end $$;
create function p0_access_test.denied(statement text,expected text,l text) returns void language plpgsql as $$
begin
 begin execute statement; exception when others then
  if sqlstate<>expected then raise exception 'Unexpected % for %: %',sqlstate,l,sqlerrm; end if;
  perform p0_access_test.ok(true,l); return;
 end;
 raise exception 'Expected rejection: %',l;
end $$;
insert into auth.users(id,email,email_confirmed_at) values
 ('a0000000-0000-4000-8000-000000000401','platform-access-admin@example.com',now()),
 ('a0000000-0000-4000-8000-000000000402','platform-access-owner@example.com',now());
insert into public.admin_users(user_id) values('a0000000-0000-4000-8000-000000000401');
insert into public.businesses(id,name,slug,owner_user_id) values
 ('a0000000-0000-4000-8000-000000000301','Access Starter','access-starter','a0000000-0000-4000-8000-000000000402'),
 ('a0000000-0000-4000-8000-000000000302','Access Paid','access-paid',null),
 ('a0000000-0000-4000-8000-000000000303','Access Race','access-race',null);
insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata,starts_at) values
 ('a0000000-0000-4000-8000-000000000301','starter','active','system','{"provisioned_by":"self_service"}','2020-01-01'),
 ('a0000000-0000-4000-8000-000000000302','starter','active','system','{"provisioned_by":"self_service"}','2020-01-01'),
 ('a0000000-0000-4000-8000-000000000303','starter','active','system','{"provisioned_by":"self_service"}','2020-01-01');
select p0_access_test.ok(not has_table_privilege('authenticated','public.platform_access_controls','insert')
 and not has_table_privilege('authenticated','public.platform_access_audit','delete')
 and not has_function_privilege('anon','public.platform_manage_access(uuid,integer,text,text,text,text,timestamptz,jsonb)','execute')
 and not has_function_privilege('service_role','public.platform_manage_access(uuid,integer,text,text,text,text,timestamptz,jsonb)','execute'),'administrative ACL');
select p0_access_test.ok((select bool_and(prosecdef and array_to_string(proconfig,',') like '%search_path=%')
 from pg_proc where oid in ('public.platform_manage_access(uuid,integer,text,text,text,text,timestamptz,jsonb)'::regprocedure,
 'public.platform_admin_access_directory(text,text,integer,integer,uuid)'::regprocedure,
 'public.platform_access_snapshot(uuid)'::regprocedure)),'secure function definitions');
set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000402';
select p0_access_test.denied($q$select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',0,'grant','test reason','CONFIRM','growth')$q$,'42501','workspace owner cannot grant');
select p0_access_test.denied($q$select * from public.platform_admin_access_directory()$q$,'42501','workspace owner cannot list customers');
select p0_access_test.denied($q$select public.platform_access_snapshot('a0000000-0000-4000-8000-000000000302')$q$,'42501','cross tenant snapshot denied');
set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000401';
select p0_access_test.denied($q$select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',0,'grant','test reason','','growth')$q$,'22023','confirmation required');
select p0_access_test.denied($q$select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',0,'grant','','CONFIRM','growth')$q$,'22023','reason required');
select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',0,'grant','approved growth','CONFIRM','growth',now()+interval '1 day');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000301')='growth','growth granted');
select p0_access_test.ok((select entitlement_key='starter' from public.business_entitlements where business_id='a0000000-0000-4000-8000-000000000301'),'underlying entitlement unchanged');
select p0_access_test.denied($q$select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',0,'suspend','stale version','CONFIRM')$q$,'40001','stale version rejected');
select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',1,'extend','extend grant','CONFIRM',null,now()+interval '2 days');
select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',2,'suspend','security review','CONFIRM');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000301') is null,'suspension dominates grant');
set request.jwt.claim.role='authenticated';
select p0_access_test.denied($q$update public.business_entitlements set metadata='{}' where business_id='a0000000-0000-4000-8000-000000000301'$q$,'42501','suspended client-context definer writes denied');
reset request.jwt.claim.role;
select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',3,'restore','review complete','CONFIRM');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000301')='growth','restore preserves grant');
select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',4,'overrides','approved reporting','CONFIRM',null,null,'{"advanced_reporting":true}');
select p0_access_test.ok(public.p0_feature_allowed('a0000000-0000-4000-8000-000000000301','advanced_reporting'),'approved capability override');
select p0_access_test.denied($q$select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',5,'overrides','unsafe override','CONFIRM',null,null,'{"sms_messaging":true}')$q$,'22023','provider override denied');
select public.platform_manage_access('a0000000-0000-4000-8000-000000000301',5,'revoke','end grant','CONFIRM');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000301')='starter','revoke to starter');
update public.platform_access_controls set grant_plan='scale',grant_starts_at=now()-interval '2 days',grant_ends_at=now()-interval '1 day'
 where business_id='a0000000-0000-4000-8000-000000000301';
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000301')='starter','expired grant falls back');
select p0_access_test.ok((select count(*)=6 from public.platform_access_audit where business_id='a0000000-0000-4000-8000-000000000301'),'all changes audited');
select p0_access_test.denied($q$delete from public.platform_access_audit where business_id='a0000000-0000-4000-8000-000000000301'$q$,'42501','audit immutable');
insert into public.servonas_subscription_plan_prices(stripe_price_id,plan_key,active) values('price_access_growth','growth',true);
insert into public.business_platform_subscriptions(business_id,stripe_customer_id,stripe_checkout_session_id,status)
 values('a0000000-0000-4000-8000-000000000302','cus_access','cs_access','checkout_pending');
insert into public.subscription_checkout_attempts(business_id,state,session_id,plan_key,payload)
 values('a0000000-0000-4000-8000-000000000302','open','cs_access','growth','{"priceId":"price_access_growth"}');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000302',0,
 '{"subscription":"sub_access","customer":"cus_access","price":"price_access_growth","status":"active","session":"cs_access","paidVerified":true,"paidInvoiceId":"in_access","paidAmountCents":5000,"paidCurrency":"usd","paidAt":"2026-12-01T00:00:00Z"}');
select public.platform_manage_access('a0000000-0000-4000-8000-000000000302',0,'grant','approved scale','CONFIRM','scale');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000302')='scale','scale grant over paid');
select p0_access_test.ok((select count(*)=1 from public.platform_subscription_collections where stripe_invoice_id='in_access'),'verified collection recorded');
select public.platform_manage_access('a0000000-0000-4000-8000-000000000302',1,'revoke','return to paid','CONFIRM');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000302')='growth','revoke restores paid');
select public.platform_manage_access('a0000000-0000-4000-8000-000000000302',2,'grant','restore scale grant','CONFIRM','scale');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000302',1,
 '{"subscription":"sub_access","customer":"cus_access","price":"price_access_growth","status":"past_due"}');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000302')='scale','failed renewal preserves grant');
select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000302',2,
 '{"subscription":"sub_access","customer":"cus_access","price":"price_access_growth","status":"canceled"}');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000302')='scale','cancellation preserves grant');
select public.platform_manage_access('a0000000-0000-4000-8000-000000000302',3,'revoke','end scale','CONFIRM');
select p0_access_test.ok(public.p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000302')='starter','revoke after cancellation restores starter');
insert into public.businesses(id,name,slug) values('a0000000-0000-4000-8000-000000000304','Access Billing Race','access-billing-race');
insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata,starts_at)
 values('a0000000-0000-4000-8000-000000000304','starter','active','system','{"provisioned_by":"self_service"}','2020-01-01');
insert into public.business_platform_subscriptions(business_id,stripe_customer_id,stripe_checkout_session_id,status)
 values('a0000000-0000-4000-8000-000000000304','cus_access_race','cs_access_race','checkout_pending');
insert into public.subscription_checkout_attempts(business_id,state,session_id,plan_key,payload)
 values('a0000000-0000-4000-8000-000000000304','open','cs_access_race','growth','{"priceId":"price_access_growth"}');
select p0_access_test.ok(not has_function_privilege('authenticated','public.manage_business_entitlement(uuid,uuid,integer,text,text,timestamptz)','execute')
 and not has_function_privilege('authenticated','public.grant_pilot_entitlement_admin(uuid,text)','execute')
 and not has_function_privilege('authenticated','public.ensure_internal_test_entitlement(uuid,text)','execute'),'legacy direct mutations revoked');
