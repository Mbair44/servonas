\set ON_ERROR_STOP on
create schema stripe_test;
create table stripe_test.assertions(label text primary key);
create function stripe_test.ok(value boolean,label text) returns void language plpgsql as $$
begin
 if value is distinct from true then raise exception 'FAIL %',label; end if;
 insert into stripe_test.assertions values(label);
end $$;
insert into public.businesses(id,name,slug) values
 ('a0000000-0000-4000-8000-000000000101','Stripe test A','stripe-native-a'),
 ('a0000000-0000-4000-8000-000000000102','Stripe test B','stripe-native-b'),
 ('a0000000-0000-4000-8000-000000000103','Stripe legacy','stripe-native-legacy');
insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata,starts_at) values
 ('a0000000-0000-4000-8000-000000000101','starter','active','system','{"provisioned_by":"self_service"}','2020-01-01'),
 ('a0000000-0000-4000-8000-000000000102','starter','active','system','{"provisioned_by":"self_service"}','2020-01-01'),
 ('a0000000-0000-4000-8000-000000000103','pilot','active','pilot','{}','2020-01-01');
insert into public.servonas_subscription_plan_prices(stripe_price_id,plan_key,active)
 values ('price_native_g','growth',true),('price_native_s','scale',true);
insert into public.business_platform_subscriptions(business_id,stripe_customer_id,stripe_checkout_session_id,status)
 values ('a0000000-0000-4000-8000-000000000101','cus_native_a','cs_native_a','checkout_pending'),
 ('a0000000-0000-4000-8000-000000000102','cus_native_b','cs_native_b','checkout_pending');
insert into public.subscription_checkout_attempts(business_id,state,session_id,plan_key,payload) values
 ('a0000000-0000-4000-8000-000000000101','open','cs_native_a','growth','{"priceId":"price_native_g"}'),
 ('a0000000-0000-4000-8000-000000000102','open','cs_native_b','scale','{"priceId":"price_native_s"}');
select stripe_test.ok(not has_function_privilege('authenticated','public.reconcile_servonas_subscription(uuid,bigint,jsonb,text,uuid)','execute')
 and not has_function_privilege('anon','public.acquire_subscription_event(text,text,uuid,text,timestamptz)','execute')
 and has_function_privilege('service_role','public.reconcile_servonas_subscription(uuid,bigint,jsonb,text,uuid)','execute'),'effective RPC ACL');
select stripe_test.ok(not has_table_privilege('authenticated','public.business_platform_subscriptions','insert')
 and not has_table_privilege('authenticated','public.business_platform_subscriptions','update')
 and not has_table_privilege('authenticated','public.business_entitlements','update'),'direct write ACL');
select stripe_test.ok(not has_function_privilege('authenticated','public.ensure_pilot_entitlement(uuid,uuid,text)','execute')
 and not has_function_privilege('anon','public.ensure_servonas_trial(uuid,integer)','execute'),'legacy helper ACL');
select stripe_test.ok((select bool_and(p.prosecdef and array_to_string(p.proconfig,',') like '%search_path=%')
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
 and p.proname in ('reconcile_servonas_subscription','acquire_subscription_event','fail_subscription_event')),'definer and search path');
