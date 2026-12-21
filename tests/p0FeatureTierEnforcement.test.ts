import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {evaluateCapability,effectiveStatus} from "../lib/entitlements/evaluate.ts";
import {mayPublishTemplate} from "../lib/website-builder/policy.ts";
import {canSendExactChannel} from "../lib/communications/exactChannelConsent.ts";

const at=new Date("2026-12-21T12:00:00Z");
const row={id:"e",entitlement_key:"starter",status:"active",starts_at:"2026-01-01T00:00:00Z",ends_at:null};
test("approved tier matrix and template eligibility",()=>{
 const matrix={
  starter:[false,false,false,false,false,false],
  growth:[true,true,true,true,false,false],
  scale:[true,true,true,true,true,true],
 } as const;
 const caps=["sms_messaging","voice_calling","smart_upsells","fleet_route_management","multi_location","advanced_reporting"] as const;
 for(const [tier,expected] of Object.entries(matrix)){
  const grant={...row,entitlement_key:tier};
  assert.deepEqual(caps.map(c=>evaluateCapability(grant,c,at).allowed),expected);
  assert.equal(evaluateCapability(grant,"advanced_team_permissions",at).allowed,tier==="scale");
  assert.equal(mayPublishTemplate(grant,"wb_playful",at),true);
  assert.equal(mayPublishTemplate(grant,"wb_signature",at),tier!=="starter");
 }
});
test("expired, suspended, invalid and grace grants fail safely",()=>{
 for(const status of ["suspended","expired","canceled","superseded","invalid"])
  assert.equal(evaluateCapability({...row,status},"online_booking",at).allowed,false);
 assert.equal(effectiveStatus({...row,ends_at:"invalid"},at),"expired");
 assert.equal(evaluateCapability({...row,status:"grace_period",grace_period_ends_at:"2026-12-22"},"online_booking",at).allowed,true);
 assert.equal(evaluateCapability({...row,status:"grace_period",grace_period_ends_at:"2026-12-20"},"online_booking",at).allowed,false);
});
test("marketing requires independently recorded phone consent; STOP wins",async()=>{
 const db=(channel:unknown[],ledger:unknown)=>({from:(table:string)=>{
  const result=table==="customer_contact_channels"?channel:ledger;
  const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:result,error:null}),then:(resolve:(v:unknown)=>void)=>resolve({data:result,error:null})};return q;
 }});
 const input={businessId:"b",channel:"phone" as const,value:"+15555550100",purpose:"marketing" as const};
 assert.equal(await canSendExactChannel(db([{consent_status:"express"}],null),input),false);
 const ledger={status:"express",source:"web_booking",evidence:{granted:true,booking_id:"b",disclosure:"text",disclosure_version:"1"}};
 assert.equal(await canSendExactChannel(db([],ledger),input),false); // Booking consent is transactional.
 const marketing={...ledger,evidence:{...ledger.evidence,purpose:"marketing"}};
 assert.equal(await canSendExactChannel(db([],marketing),input),true);
 assert.equal(await canSendExactChannel(db([{consent_status:"opted_out"}],marketing),input),false);
});

// Isolated PostgreSQL WASM fixture. This is not native concurrency evidence.
test("tier migration enforces direct writes, consent and revision windows in isolated SQL",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create table public.businesses(id uuid primary key,is_deleted boolean default false);
   create table public.business_pricing_profiles(business_id uuid,rollout_enabled boolean,plan_key text,billing_anchor_at timestamptz);
   create table public.manual_booking_usage_ledger(id uuid default gen_random_uuid(),business_id uuid,cycle_starts_at timestamptz,
    request_key text,actor_user_id uuid,origin text,state text,finalized_at timestamptz);
   create function public.pricing_billing_cycle_bounds(timestamptz,timestamptz)
    returns table(cycle_starts_at timestamptz) language sql as 'select $1';
   create table public.business_entitlements(id uuid,business_id uuid,entitlement_key text,status text,source text,
    starts_at timestamptz,ends_at timestamptz,grace_period_ends_at timestamptz,created_at timestamptz,metadata jsonb);
   create table public.business_platform_subscriptions(business_id uuid,status text,stripe_subscription_id text);
   create function public.is_business_member(uuid) returns boolean language sql as 'select true';
   create function public.has_business_role(uuid,text[]) returns boolean language sql as 'select true';
   create function public.website_visual_plan(b uuid) returns text language sql as 'select null::text';
   create table public.customer_sms_consents(business_id uuid,customer_id uuid,phone_e164 text,status text,source text,
    evidence jsonb,provider_message_id text,recorded_at timestamptz default now(),updated_at timestamptz default now(),
    unique(business_id,phone_e164));
   create table public.customers(id uuid,business_id uuid,phone_normalized text,is_deleted boolean default false,
    sms_consent_status text,sms_consent_recorded_at timestamptz,updated_at timestamptz);
   create table public.public_booking_submissions(id uuid,business_id uuid,status text,sms_consent boolean,job_id uuid,customer_id uuid);
   create table public.customer_contact_channels(business_id uuid,channel_type text,normalized_value text,
    customer_id uuid,consent_status text,consent_source text,consent_recorded_at timestamptz);
   create policy "owners and admins manage customer contact channels" on public.customer_contact_channels using(true);
   create table public.website_visual_sites(id uuid,business_id uuid,published_revision_id uuid);
   create table public.website_visual_revisions(id uuid,business_id uuid,site_id uuid,created_at timestamptz);
  `);
  const tables=["business_smart_upsell_settings","smart_upsell_eligible_inventory_items","smart_upsell_excluded_inventory_items",
   "smart_upsell_eligible_packages","smart_upsell_trigger_categories","smart_upsell_offers","smart_upsell_sms_deliveries",
   "route_plans","technician_routes","route_stops","route_legs","route_optimization_runs","route_suggestions"];
  for(const t of tables)await db.exec(`create table public.${t}(business_id uuid,calculation_status text,stale_at timestamptz,version int,updated_at timestamptz)`);
  await db.exec(await readFile(new URL("../supabase/migrations/20261222000000_p0_feature_tier_enforcement.sql",import.meta.url),"utf8"));
  const b="00000000-0000-4000-8000-000000000001";
  await db.exec(`insert into businesses(id) values('${b}')`);
  await db.exec(`insert into business_entitlements values(gen_random_uuid(),'${b}','starter','active','system',now()-interval '1 day',null,null,now(),'{}')`);
  const plan=async()=> (await db.query<{p:string|null}>(`select p0_effective_entitlement_plan('${b}') p`)).rows[0].p;
  assert.equal(await plan(),"starter");
  for(let i=0;i<10;i++){
   const result=await db.query<{allowed:boolean}>(`select allowed from claim_manual_booking_allowance('${b}','request-${i}',null)`);
   assert.equal(result.rows[0].allowed,true);
  }
  assert.equal((await db.query<{allowed:boolean}>(`select allowed from claim_manual_booking_allowance('${b}','request-10',null)`)).rows[0].allowed,false);
  assert.equal((await db.query<{reason:string}>(`select reason from claim_manual_booking_allowance('${b}','request-0',null)`)).rows[0].reason,"idempotent");
  await assert.rejects(db.exec(`insert into business_smart_upsell_settings(business_id) values('${b}')`),/entitlement/);
  await db.exec("update business_entitlements set entitlement_key='growth'");
  assert.equal(await plan(),"growth");
  await db.exec(`insert into business_smart_upsell_settings(business_id) values('${b}')`);
  await db.exec("update business_entitlements set status='suspended'");
  assert.equal(await plan(),null);
  await assert.rejects(db.exec(`insert into route_plans(business_id) values('${b}')`),/entitlement/);
  await db.exec("update business_entitlements set status='active',source='billing_sync',metadata='{\"stripe_subscription_id\":\"sub_test\"}'");
  assert.equal(await plan(),null);
  await db.exec(`insert into business_platform_subscriptions values('${b}','active','sub_test')`);
  assert.equal(await plan(),"growth");
  await db.exec("update business_platform_subscriptions set status='incomplete'");
  assert.equal(await plan(),null);
  await db.exec("grant insert on customer_contact_channels to authenticated; set role authenticated");
  await assert.rejects(db.exec(`insert into customer_contact_channels(business_id,channel_type,consent_status) values('${b}','phone','express')`),/consent/);
  await db.exec("reset role");
  await db.exec("update business_platform_subscriptions set status='active'");
  await db.exec("update business_entitlements set source='system',entitlement_key='starter'");
  const site="00000000-0000-4000-8000-000000000002";
  await db.exec(`insert into website_visual_sites values('${site}','${b}',null)`);
  for(let i=1;i<=6;i++){
   await db.exec(`insert into website_visual_revisions values(gen_random_uuid(),'${b}','${site}',now()-interval '${i} days')`);
  }
  const revisions=(await db.query<{id:string}>("select id from website_visual_revisions order by created_at desc")).rows;
  await db.exec(`update website_visual_sites set published_revision_id='${revisions[0].id}'`);
  await assert.rejects(db.exec(`update website_visual_sites set published_revision_id='${revisions[5].id}'`),/Revision outside/);
  await db.exec("update business_entitlements set entitlement_key='growth'");
  await db.exec(`update website_visual_sites set published_revision_id='${revisions[5].id}'`);
  await db.exec("update business_entitlements set entitlement_key='starter'");
  const pointer=await db.query<{published_revision_id:string}>("select published_revision_id from website_visual_sites");
  assert.equal(pointer.rows[0].published_revision_id,revisions[5].id); // Downgrade preserves published content.

  const privileges=await db.query<{allowed:boolean}>("select has_function_privilege('authenticated','public.p0_effective_entitlement_plan(uuid)','execute') allowed");
  assert.equal(privileges.rows[0].allowed,false);
  const customer="00000000-0000-4000-8000-000000000003",submission="00000000-0000-4000-8000-000000000004";
  await db.exec(`insert into customers(id,business_id,phone_normalized,sms_consent_status) values('${customer}','${b}','+15555550100','unknown');
   insert into public_booking_submissions values('${submission}','${b}','accepted',true,gen_random_uuid(),'${customer}');`);
  await db.exec(`select record_public_service_sms_consent('${submission}','disclosure','v1')`);
  assert.equal((await db.query<{status:string}>("select status from customer_sms_consents")).rows[0].status,"express");
  await db.exec("update customer_sms_consents set status='opted_out'");
  await db.exec(`select record_public_service_sms_consent('${submission}','disclosure','v1')`);
  assert.equal((await db.query<{status:string}>("select status from customer_sms_consents")).rows[0].status,"opted_out");
  await db.exec("update public_booking_submissions set sms_consent=false");
  await assert.rejects(db.exec(`select record_public_service_sms_consent('${submission}','disclosure','v1')`),/consent required/);
  const consentAcl=await db.query<{allowed:boolean}>("select has_function_privilege('authenticated','public.record_public_service_sms_consent(uuid,text,text)','execute') allowed");
  assert.equal(consentAcl.rows[0].allowed,false);
 }finally{await db.close();}
});
