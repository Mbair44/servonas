// Single-session PostgreSQL smoke tests. Native concurrent sessions remain a release gate.
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const db=new PGlite(),read=p=>readFile(new URL("../"+p,import.meta.url),"utf8");
const a="00000000-0000-0000-0000-000000000001",b="00000000-0000-0000-0000-000000000002",u="00000000-0000-0000-0000-000000000011";
let n=0;const eq=(x,y)=>{assert.deepEqual(x,y);n++},q=async s=>(await db.query(s)).rows[0],reject=async s=>{await assert.rejects(()=>db.exec(s));n++};
try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 grant usage on schema auth to authenticated,service_role,anon;
 create table businesses(id uuid primary key,is_deleted boolean default false);
 create table business_members(business_id uuid,user_id uuid,role text);
 create function has_business_role(b uuid,r text[]) returns boolean language sql as $$select exists(select 1 from business_members where business_id=b and user_id=auth.uid() and role=any(r))$$;
 create function is_servonas_platform_admin() returns boolean language sql as $$select false$$;
 create table personalized_workspace_setup(business_id uuid primary key,version bigint default 1,updated_at timestamptz default now());
 create table business_platform_subscriptions(business_id uuid primary key,stripe_customer_id text,stripe_subscription_id text,stripe_checkout_session_id text,status text);
 create table business_pricing_profiles(business_id uuid primary key,plan_key text,rollout_enabled boolean,billing_anchor_at timestamptz,legacy_pricing_preserved boolean,updated_at timestamptz default now());
 create table business_entitlements(id uuid default gen_random_uuid(),updated_at timestamptz default now(),business_id uuid,entitlement_key text,status text,source text,metadata jsonb,starts_at timestamptz,ends_at timestamptz);
 create table servonas_subscription_plan_prices(stripe_price_id text,plan_key text,active boolean);
 create table manual_booking_usage_ledger(id uuid primary key default gen_random_uuid(),business_id uuid,cycle_starts_at timestamptz,request_key text,actor_user_id uuid,origin text,state text,finalized_at timestamptz);
 insert into auth.users values('${u}');insert into businesses values('${a}',false),('${b}',false);
 insert into business_members values('${a}','${u}','owner');
 insert into personalized_workspace_setup(business_id) values('${a}');
 insert into business_pricing_profiles(business_id,plan_key,rollout_enabled,billing_anchor_at) values('${a}','starter',true,now()-interval '1 day');`);
 const pricing=await read("supabase/migrations/20261122000100_three_tier_pricing_phase_b.sql");
 const start=pricing.indexOf("create or replace function public.pricing_billing_cycle_bounds");
 await db.exec(pricing.slice(start,pricing.indexOf("create table",start)));
 const launch=await read("supabase/migrations/20261219142748_launch_entitlement_invitation_security.sql");
 const c=launch.indexOf("create or replace function public.claim_manual_booking_allowance");
 await db.exec(launch.slice(c,launch.indexOf("revoke all on function public.claim_manual_booking_allowance",c)));
 await db.exec(await read("supabase/migrations/20261220090000_phase3g_dashboard_readiness.sql"));
 await db.exec(`set test.uid='${u}';set role authenticated;select acknowledge_payment_fees('${a}');select set_dashboard_setup_dismissed('${a}',true);`);
 await reject(`select acknowledge_payment_fees('${b}')`);
 await reject(`select set_dashboard_setup_dismissed('${b}',true)`);
 await reject(`select reserve_subscription_checkout('${a}','growth','{}')`);
 await db.exec("reset role");
 eq((await q("select version from payment_fee_disclosure_acknowledgments")).version,"2026-12-v1");
 eq((await q("select dashboard_dismissed_at is not null d from personalized_workspace_setup")).d,true);
 const claim=key=>`select * from claim_manual_booking_allowance('${a}','${key}','${u}')`;
 for(let i=0;i<=11;i++){
  const row=await q(claim("request-"+i));eq(row.allowed,i<10);
  if(row.usage_id)await db.exec(`update manual_booking_usage_ledger set state='consumed' where id='${row.usage_id}'`);
 }
 eq((await q(claim("request-0"))).allowed,true);
 await db.exec("set role service_role");
 const reserve=`select reserve_subscription_checkout('${a}','growth','{"priceId":"price_test"}') a`;
 const attempt=(await q(reserve)).a;eq((await q(reserve)).a.attempt_id,attempt.attempt_id);
 await db.exec(`select attach_subscription_checkout('${a}','${attempt.attempt_id}','cs_test','cus_test')`);
 eq((await q(reserve)).a.session_id,"cs_test");
 eq((await q(`select expire_subscription_checkout('${a}','${attempt.attempt_id}','cs_test') x`)).x,true);
 const next=(await q(reserve)).a;assert.notEqual(next.attempt_id,attempt.attempt_id);n++;
 await db.exec("reset role");
 await db.exec(`insert into business_entitlements(business_id,entitlement_key,status,source,metadata,starts_at) values
  ('${a}','starter','active','system','{"provisioned_by":"self_service"}',now()-interval '1 day');
  insert into servonas_subscription_plan_prices values('price_test','growth',true);
  `);
 // The first checkout was expired; the replacement must be attached before activation.
 await db.exec(`select attach_subscription_checkout('${a}','${next.attempt_id}','cs_next','cus_test');
  update business_platform_subscriptions set stripe_subscription_id='sub_test' where business_id='${a}';`);
 eq((await q(`select activate_self_service_subscription('${a}','sub_test','price_test','past_due') v`)).v,false);
 eq((await q(`select activate_self_service_subscription('${b}','sub_test','price_test','active') v`)).v,false);
 eq((await q(`select activate_self_service_subscription('${a}','sub_test','price_test','trialing') v`)).v,true);
 eq((await q(`select plan_key from business_pricing_profiles where business_id='${a}'`)).plan_key,"growth");
 eq((await q(`select activate_self_service_subscription('${a}','sub_test','price_test','active') v`)).v,false);
 await db.exec("reset role;update business_platform_subscriptions set stripe_subscription_id='sub_existing'");
 await reject(reserve);
 console.log(`Phase 3G.5 embedded SQL: ${n} assertions passed (single session).`);
}finally{await db.close()}
