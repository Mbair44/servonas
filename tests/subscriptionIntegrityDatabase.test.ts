import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

// Isolated schema fixture for exercising the exact forward migration. This is
// serial PostgreSQL/WASM coverage; independent-session CI remains required.
test("subscription integrity migration and reconciliation",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create function ensure_pilot_entitlement(uuid,uuid,text) returns void language sql as 'select';
   create function ensure_servonas_trial(uuid,integer) returns void language sql as 'select';
   create table businesses(id uuid primary key,is_deleted boolean not null default false);
   create table business_platform_subscriptions(
    business_id uuid primary key references businesses(id),stripe_customer_id text unique,
    stripe_subscription_id text unique,stripe_checkout_session_id text,stripe_price_id text,
    plan_key text,status text not null,trial_ends_at timestamptz,current_period_ends_at timestamptz,
    cancel_at_period_end boolean default false,stripe_last_event_created_at timestamptz,updated_at timestamptz default now());
   create table business_entitlements(id uuid primary key default gen_random_uuid(),business_id uuid references businesses(id),
    entitlement_key text,status text,source text,metadata jsonb default '{}',starts_at timestamptz default now(),
    ends_at timestamptz,grace_period_ends_at timestamptz,version integer default 1,updated_at timestamptz default now(),
    check(ends_at is null or ends_at>starts_at));
   create unique index one_primary on business_entitlements(business_id) where status in ('active','grace_period','scheduled');
   create table business_entitlement_audit_events(business_id uuid,entitlement_id uuid,event_type text,entitlement_key text,status text,metadata jsonb);
   create table business_pricing_profiles(business_id uuid primary key,plan_key text,rollout_enabled boolean,
    billing_anchor_at timestamptz,legacy_pricing_preserved boolean,updated_at timestamptz default now());
   create table servonas_subscription_plan_prices(stripe_price_id text primary key,plan_key text,active boolean);
   create table subscription_checkout_attempts(business_id uuid primary key,attempt_id uuid default gen_random_uuid(),
    state text,session_id text,plan_key text,payload jsonb,created_at timestamptz default now());
   create table stripe_subscription_event_receipts(event_id text primary key,event_type text,business_id uuid,
    subscription_id text,event_created_at timestamptz,processing_state text not null,attempts integer default 1,
    last_error text,created_at timestamptz default now(),updated_at timestamptz default now(),applied_at timestamptz);
   insert into businesses(id) values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
   insert into business_platform_subscriptions(business_id,stripe_customer_id,stripe_checkout_session_id,status)
    values ('00000000-0000-0000-0000-000000000001','cus_1','cs_1','checkout_pending'),
    ('00000000-0000-0000-0000-000000000002','cus_2','cs_2','checkout_pending');
   insert into business_entitlements(business_id,entitlement_key,status,source,metadata,starts_at)
    values ('00000000-0000-0000-0000-000000000001','starter','active','system','{"provisioned_by":"self_service"}','2020-01-01'),
    ('00000000-0000-0000-0000-000000000002','pilot','active','pilot','{}','2020-01-01');
   insert into servonas_subscription_plan_prices values ('price_g','growth',true),('price_s','scale',true);
   insert into subscription_checkout_attempts(business_id,state,session_id,plan_key,payload)
    values ('00000000-0000-0000-0000-000000000001','open','cs_1','growth','{"priceId":"price_g"}');
  `);
  await db.exec(await readFile("supabase/migrations/20261221221314_stripe_payment_integrity.sql","utf8"));
  const b="00000000-0000-0000-0000-000000000001",other="00000000-0000-0000-0000-000000000002";
  const claim=async(id:string)=>(await db.query("select acquire_subscription_event($1,'customer.subscription.updated',$2::uuid,'sub_1',now()) token",[id,b])).rows[0] as {token:string|null};
  const sync=async(version:number,snapshot:Record<string,unknown>={},event:string|null=null,token:string|null=null,business=b)=>
   db.query("select reconcile_servonas_subscription($1::uuid,$2,$3::jsonb,$4,$5::uuid) result",
    [business,version,JSON.stringify({subscription:"sub_1",customer:"cus_1",price:"price_g",status:"active",session:"cs_1",paidVerified:true,...snapshot}),event,token]);
  const row=async(sql:string)=>(await db.query(sql)).rows[0] as Record<string,unknown>;
  const first=await claim("evt_1");assert.ok(first.token);assert.equal((await claim("evt_1")).token,null);
  await assert.rejects(sync(0,{paidVerified:false},"evt_1",first.token));
  assert.equal((await row("select status from business_platform_subscriptions where stripe_customer_id='cus_1'")).status,"checkout_pending");
  assert.equal((await row("select processing_state from stripe_subscription_event_receipts where event_id='evt_1'")).processing_state,"processing");
  await db.query("select fail_subscription_event('evt_1',$1::uuid)",[first.token]);
  const retry=await claim("evt_1");assert.ok(retry.token);assert.notEqual(retry.token,first.token);
  await assert.rejects(sync(0,{},"evt_1",first.token));
  await db.exec(`create function reject_audit() returns trigger language plpgsql as $$ begin raise exception 'injected'; end $$;
   create trigger reject_audit before insert on business_entitlement_audit_events for each row execute function reject_audit();`);
  await assert.rejects(sync(0,{},"evt_1",retry.token));
  assert.equal((await row("select count(*)::int n from business_pricing_profiles")).n,0);
  assert.equal((await row("select processing_state from stripe_subscription_event_receipts where event_id='evt_1'")).processing_state,"processing");
  await db.exec("drop trigger reject_audit on business_entitlement_audit_events");
  await sync(0,{},"evt_1",retry.token);
  assert.equal((await claim("evt_1")).token,null);
  assert.equal((await row("select entitlement_key from business_entitlements where source='billing_sync'")).entitlement_key,"growth");
  assert.equal((await row("select plan_key from business_pricing_profiles")).plan_key,"growth");
  assert.equal((await row("select count(*)::int n from business_entitlement_audit_events")).n,1);
  await assert.rejects(sync(1,{price:"price_s",paidVerified:false}));
  assert.equal((await row("select entitlement_key from business_entitlements where source='billing_sync'")).entitlement_key,"growth");
  await assert.rejects(sync(0)); // stale snapshot
  await assert.rejects(sync(1,{customer:"cus_2"}));
  await assert.rejects(sync(0,{},null,null,other)); // cross-tenant customer
  await db.exec("update business_entitlements set status='suspended' where source='billing_sync'");
  await sync(1,{price:"price_s"});
  assert.equal((await row("select status from business_entitlements where source='billing_sync'")).status,"suspended");
  assert.equal((await row("select plan_key from business_pricing_profiles")).plan_key,"growth");
  await db.exec("update business_entitlements set status='active' where source='billing_sync'");
  await sync(2,{status:"past_due",paidVerified:false});
  const grace=await row("select grace_period_ends_at from business_entitlements where source='billing_sync'");
  await sync(3,{status:"past_due",paidVerified:false});
  assert.deepEqual(await row("select grace_period_ends_at from business_entitlements where source='billing_sync'"),grace);
  assert.equal((await row("select entitlement_key from business_entitlements where source='pilot'")).entitlement_key,"pilot");
  await sync(4,{status:"canceled"});
  assert.equal((await row("select status from business_entitlements where entitlement_key='growth'")).status,"expired");
  assert.equal((await row("select status from business_entitlements where entitlement_key='starter'")).status,"active");
  const reserve=async()=>(await db.query("select reserve_subscription_checkout($1::uuid,'scale',$2::jsonb) a",[b,JSON.stringify({priceId:"price_s"})])).rows[0] as {a:{attempt_id:string}};
  const next=await reserve();assert.equal((await reserve()).a.attempt_id,next.a.attempt_id);
  assert.equal((await row("select stripe_subscription_id from business_platform_subscriptions where stripe_customer_id='cus_1'")).stripe_subscription_id,null);
  assert.equal((await row("select has_function_privilege('authenticated','reconcile_servonas_subscription(uuid,bigint,jsonb,text,uuid)','execute') allowed")).allowed,false);
  assert.equal((await row("select has_table_privilege('authenticated','business_platform_subscriptions','update') allowed")).allowed,false);
  assert.equal((await row("select has_function_privilege('service_role','reconcile_servonas_subscription(uuid,bigint,jsonb,text,uuid)','execute') allowed")).allowed,true);
  assert.equal((await row("select has_function_privilege('authenticated','ensure_pilot_entitlement(uuid,uuid,text)','execute') allowed")).allowed,false);
  assert.equal((await row("select has_function_privilege('authenticated','ensure_servonas_trial(uuid,integer)','execute') allowed")).allowed,false);
  await db.exec("set role authenticated");
  await assert.rejects(sync(4));
  await db.exec("reset role");
 }finally{await db.close();}
});
