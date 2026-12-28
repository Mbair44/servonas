// Single-session disposable PostgreSQL/WASM fixture. All providers are injected.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {PGlite} from "@electric-sql/pglite";
import {dispatchPaymentFailures} from "../lib/paymentFailure/worker";
import {resolveSmsConsent} from "../lib/communications/smsConsentResolution";

const read=(path:string)=>readFileSync(resolve(process.cwd(),path),"utf8");
async function main(){
const db=new PGlite();
const migrations="supabase/migrations/";
const sql=async(statement:string,params:unknown[]=[])=>db.query(statement,params);
const originalFetch=globalThis.fetch;
globalThis.fetch=async()=>{throw Error("External delivery is forbidden in this fixture");};
process.env.JIRA183_FAILURE_DELIVERY_MODE="live";
try{
 await db.exec(read("tests/fixtures/jira183_schema.sql"));
 await db.exec(read(migrations+"20261226001333_jira183_failure_reconciliation.sql"));
 await db.exec(read("tests/fixtures/jira183_notification_schema.sql"));
 const role=read(migrations+"20261217000400_jira171_booking_dispatch.sql")
  .split("create function public.booking_notification_workspace_role(")[1].split("grant execute on function public.booking_notification_workspace_role")[0];
 await db.exec("create function public.booking_notification_workspace_role("+role);
 await db.exec(read(migrations+"20261226032522_jira183_failure_notifications.sql"));
 // PGlite executes a multi-statement batch in one transaction, so now()
 // remains fixed. The historical seed is still inserted before activation.
 const fixture=read("tests/fixtures/jira183_notification_behavior.sql")
  .replace("activated_at=clock_timestamp()","activated_at=now()-interval '1 second'");
 await db.exec(fixture.split("-- Replaying the same reconciliation")[0]);
 await db.exec(fixture.slice(fixture.indexOf("select reconcile_retired_automatic_payment"),fixture.indexOf("select * from claim_payment_failure_deliveries")));
 const count=async(table:string)=>Number((await sql("select count(*) n from "+table)).rows[0].n);
 assert.equal(await count("payment_failure_incidents"),2);
 assert.equal(await count("payment_failure_deliveries"),3);
 await db.exec(`alter table customers add column phone text,add column secondary_phone text,
  add column phone_normalized text,add column sms_consent_status text,add column sms_opted_out_at timestamptz,
  add column is_deleted boolean default false,add column merged_into_customer_id uuid;
  create table customer_sms_consents(business_id uuid,phone_e164 text,customer_id uuid,status text,evidence jsonb);
  create table customer_contact_channels(business_id uuid,channel_type text,normalized_value text,is_active boolean,consent_status text);
  update customers set phone='+16025550123',phone_normalized='+16025550123',sms_consent_status='opted_out';
  insert into customer_sms_consents values('00000000-0000-0000-0000-000000000001','+16025550123',
   '00000000-0000-0000-0000-000000000031','opted_out','{}');`);
 const consentDb={from(table:string){
  if(!["customers","customer_sms_consents","customer_contact_channels"].includes(table))throw Error("Unexpected table");
  const filters:[string,unknown][]=[];
  const execute=async()=>{const where=filters.map(([key],i)=>{if(!/^[a-z_][a-z_0-9]*$/.test(key))throw Error("Invalid column");return key+"=$"+(i+1);}).join(" and ");
   return {data:(await sql("select * from "+table+(where?" where "+where:""),filters.map(x=>x[1]))).rows,error:null};};
  const chain={select:()=>chain,eq:(key:string,value:unknown)=>{filters.push([key,value]);return chain;},
   maybeSingle:async()=>{const r=await execute();return {...r,data:r.data[0]??null};},
   then:(yes:Parameters<Promise<Awaited<ReturnType<typeof execute>>>["then"]>[0],no:Parameters<Promise<Awaited<ReturnType<typeof execute>>>["then"]>[1])=>execute().then(yes,no)};
  return chain;
 }};
 const adapter={async rpc(name:string,args:Record<string,unknown>){
  const result=name==="claim_payment_failure_deliveries"
   ?await sql("select coalesce(jsonb_agg(to_jsonb(t)),'[]') data from claim_payment_failure_deliveries($1) t",[args.p_limit])
   :name==="payment_failure_delivery_context"
    ?await sql("select payment_failure_delivery_context($1::uuid) data",[args.p_id])
    :name==="finish_payment_failure_delivery"
     ?await sql("select finish_payment_failure_delivery($1::uuid,$2,$3,$4) data",[args.p_id,args.p_status,args.p_outcome,args.p_reference])
     :(()=>{throw Error("Unexpected RPC");})();
  return {data:result.rows[0].data,error:null};
 }};
 let sms=0,push=0;
 const providers={consent:async(c:import("../lib/paymentFailure/delivery").FailureContext)=>resolveSmsConsent(consentDb,{
  businessId:c.businessId,customerId:c.customerId!,phone:"+16025550123",purpose:"marketing"}),
  sms:async()=>{sms++;return {sid:"mock-sms"};},
  push:async()=>{push++;return {kind:"accepted" as const,ticketId:"mock-expo"};}};
 assert.equal((await resolveSmsConsent(consentDb,{businessId:"00000000-0000-0000-0000-000000000001",
  customerId:"00000000-0000-0000-0000-000000000031",phone:"+16025550123",purpose:"marketing"})).reason,"opted_out");
 assert.equal((await dispatchPaymentFailures(adapter,providers)).claimed,3);
 assert.equal(sms,0);assert.equal(push,2);
 assert.equal((await dispatchPaymentFailures(adapter,providers)).claimed,0);
 assert.equal(Number((await sql("select count(*) n from payment_failure_deliveries where status='suppressed' and outcome='opted_out'")).rows[0].n),1);
 // Independent synthetic opt-in scenario; never resubmit accepted deliveries.
 await db.exec(`update customers set sms_consent_status='express';
  update customer_sms_consents set status='express',evidence='{"marketing_consent":true,"marketing_disclosure":"Synthetic disclosure","marketing_consented_at":"2026-12-01T00:00:00Z"}';
  update payment_failure_deliveries set status='pending',started_at=null where channel='sms'`);
 assert.equal((await dispatchPaymentFailures(adapter,providers)).claimed,1);
 assert.equal(sms,1);assert.equal(push,2);
 assert.equal((await dispatchPaymentFailures(adapter,providers)).claimed,0);
 await db.exec("update payment_failure_deliveries set status='submitting' where channel='push' and recipient_id='00000000-0000-0000-0000-000000000012'; update business_members set role='staff' where user_id='00000000-0000-0000-0000-000000000012'");
 assert.equal((await sql("select payment_failure_delivery_context(id) data from payment_failure_deliveries where channel='push' and recipient_id='00000000-0000-0000-0000-000000000012'")).rows[0].data,null);
 // Exercise the actual permission functions with one unchanged manager identity.
 await db.exec(`alter table employees add column id uuid default gen_random_uuid() unique,
  add column employment_status text default 'active',add column termination_date timestamptz;
  create function public.is_servonas_platform_admin() returns boolean language sql stable as $$select false$$;
  grant usage on schema auth to authenticated;
  insert into business_members values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner');
  insert into employees(business_id,auth_user_id,is_active) values
   ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013',true);`);
 const permissionSql=read(migrations+"20261226000100_jira127_authorization_candidate.sql");
 await db.exec(permissionSql.slice(permissionSql.indexOf("create table public.employee_financial_permissions"),
  permissionSql.indexOf("-- Private transaction context")));
 await db.exec(permissionSql.slice(permissionSql.indexOf("create function public.has_active_financial_identity"),
  permissionSql.indexOf("-- Reconcile the exact predicates")));
 const business="00000000-0000-0000-0000-000000000001",manager="00000000-0000-0000-0000-000000000013";
 const employee=String((await sql("select id from employees where auth_user_id=$1::uuid",[manager])).rows[0].id);
 const identity=async(id:string)=>sql("select set_config('fixture.uid',$1,false)",[id]);
 const authorized=async(id:string)=>Boolean((await sql("select financial_authorization($1::uuid)->>'ordinary' = 'true' allowed",[id])).rows[0].allowed);
 const change=async(enabled:boolean)=>{await identity("00000000-0000-0000-0000-000000000011");
  await sql("select set_employee_financial_permission($1::uuid,$2::uuid,$3)",[business,employee,enabled]);};
 await db.exec("set role authenticated");
 await identity(manager);assert.equal(await authorized(business),false);
 await change(true);await identity(manager);assert.equal(await authorized(business),true);
 assert.equal(await authorized("00000000-0000-0000-0000-000000000021"),false);
 await change(false);await identity(manager);assert.equal(await authorized(business),false);
 assert.equal((await sql("select has_table_privilege('authenticated','public.employee_financial_permissions','select') exposed")).rows[0].exposed,false);
 await db.exec("reset role");
 console.log(JSON.stringify({incidents:2,deliveryRows:3,mockPush:push,mockSms:sms,optOutSuppressed:true,
  duplicateReplaySuppressed:true,revokedRecipientSuppressed:true,existingSessionRevocation:true,
  crossTenantDenied:true,permissionTablePrivate:true,liveProviderDelivery:false}));
}finally{globalThis.fetch=originalFetch;await db.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
