\set ON_ERROR_STOP on
create function stripe_test.denied(statement text,expected text,label text) returns void language plpgsql as $$
begin
 begin execute statement;
 exception when others then
  if sqlstate<>expected then raise exception 'Unexpected SQLSTATE % for %: %',sqlstate,label,sqlerrm; end if;
  perform stripe_test.ok(true,label); return;
 end;
 raise exception 'Expected rejection %',label;
end $$;
select stripe_test.ok((select reconciliation_version=1 and plan_key='growth' from public.business_platform_subscriptions
 where business_id=:'a'),'single concurrent update');
select stripe_test.ok((select entitlement_key='growth' and status='active' from public.business_entitlements
 where business_id=:'a' and source='billing_sync'),'growth activated');
select stripe_test.ok((select count(*)=1 from public.business_entitlement_audit_events
 where business_id=:'a' and event_type='subscription_reconciled'),'one audit');
select claim_token as token from public.stripe_subscription_event_receipts where event_id='evt_race' \gset
select public.fail_subscription_event('evt_race',:'token');
select public.acquire_subscription_event('evt_race','customer.subscription.updated',:'a','sub_native_a',now()) as retry \gset
select stripe_test.ok(:'retry'::uuid<>:'token'::uuid,'retry issues a new lease');
select stripe_test.denied(format('select public.reconcile_servonas_subscription(%L,1,%L::jsonb,%L,%L)',
 :'a','{"subscription":"sub_native_a","customer":"cus_native_a","price":"price_native_g","status":"active","paidVerified":true}',
 'evt_race',:'token'),'42501','old lease rejected');
select public.reconcile_servonas_subscription(:'a',1,
 '{"subscription":"sub_native_a","customer":"cus_native_a","price":"price_native_g","status":"active","paidVerified":true}',
 'evt_race',:'retry');
select stripe_test.ok((select processing_state='applied' from public.stripe_subscription_event_receipts
 where event_id='evt_race'),'receipt applied after sync');
select stripe_test.ok(public.acquire_subscription_event('evt_race','customer.subscription.updated',:'a','sub_native_a',now()) is null,'duplicate ignored');
select stripe_test.denied(format('select public.reconcile_servonas_subscription(%L,2,%L::jsonb)',:'a',
 '{"subscription":"sub_native_a","customer":"cus_native_b","price":"price_native_g","status":"active","paidVerified":true}'),
 '42501','cross tenant rejected');
select stripe_test.denied(format('select public.reconcile_servonas_subscription(%L,2,%L::jsonb)',:'a',
 '{"subscription":"sub_native_a","customer":"cus_native_a","price":"price_native_s","status":"active","paidVerified":false}'),
 'P0001','unpaid upgrade rejected');
create function stripe_test.reject_audit() returns trigger language plpgsql as $$ begin raise exception 'injected'; end $$;
create trigger stripe_test_reject_audit before insert on public.business_entitlement_audit_events
 for each row execute function stripe_test.reject_audit();
select stripe_test.denied(format('select public.reconcile_servonas_subscription(%L,0,%L::jsonb)',:'b',:'snapshot_b'),
 'P0001','injected audit failure');
select stripe_test.ok((select reconciliation_version=0 and stripe_subscription_id is null
 from (select reconciliation_version,stripe_subscription_id from public.business_platform_subscriptions where business_id=:'b') s),
 'subscription rollback');
select stripe_test.ok(not exists(select 1 from public.business_pricing_profiles where business_id=:'b' and plan_key='scale'),
 'pricing rollback');
select stripe_test.ok((select entitlement_key='starter' and status='active' from public.business_entitlements
 where business_id=:'b' and source='system'),'entitlement rollback');
drop trigger stripe_test_reject_audit on public.business_entitlement_audit_events;
update public.business_entitlements set status='suspended' where business_id=:'b' and source='system';
select public.reconcile_servonas_subscription(:'b',0,:'snapshot_b'::jsonb);
select stripe_test.ok((select status='suspended' and entitlement_key='starter' from public.business_entitlements
 where business_id=:'b' and source='system'),'suspension preserved');
select stripe_test.ok(not exists(select 1 from public.business_pricing_profiles where business_id=:'b' and plan_key='scale'),
 'suspended pricing preserved');
select public.reconcile_servonas_subscription(:'a',2,
 '{"subscription":"sub_native_a","customer":"cus_native_a","price":"price_native_g","status":"canceled"}');
select stripe_test.ok((select status='expired' from public.business_entitlements where business_id=:'a' and entitlement_key='growth'),
 'paid access ended');
select stripe_test.ok((select count(*)=1 from public.business_entitlements where business_id=:'a' and entitlement_key='starter' and status='active'),
 'starter restored');
select stripe_test.ok((select plan_key='starter' from public.business_pricing_profiles where business_id=:'a'),'starter pricing restored');
select stripe_test.ok((select entitlement_key='pilot' and status='active' from public.business_entitlements
 where business_id='a0000000-0000-4000-8000-000000000103'),'legacy preserved');
set role authenticated;
do $$ begin
 begin update public.business_platform_subscriptions set status='active'; raise exception 'unexpected write'; exception when insufficient_privilege then null; end;
 begin perform public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000101',0,'{}');
  raise exception 'unexpected RPC'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select stripe_test.ok(true,'authenticated direct write and RPC denied');
