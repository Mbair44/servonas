import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {bindTenantTaxLifecycle,loadTenantTaxEligibility} from "../lib/taxLifecycle/accepted.ts";
import {drainTaxJobs,postTaxJob,type TaxJob} from "../lib/taxLifecycle/worker.ts";
const uid=(n:number)=>`00000000-0000-0000-0000-${String(n).padStart(12,"0")}`;
const snapshot={calculationId:"taxcalc_1",providerMetadata:{connectedAccountId:"acct_A"},settings:{calculationMethod:"automatic",displayMode:"exclusive"},lines:[{id:"rental",amountCents:1000,taxCents:83,providerDetails:{}}]};
const scope={businessId:uid(1),activationId:uid(10),startAt:"2026-12-16T00:00:00Z",connectedAccountId:"acct_A"};
test("snapshot requires an eligible tenant and matching account",async()=>{
 let calls=0;
 const db={rpc:async()=>{calls++;return {data:scope,error:null};}};
 assert.equal(await loadTenantTaxEligibility(db,uid(1),"disabled"),null);assert.equal(calls,0);
 assert.deepEqual(await loadTenantTaxEligibility(db,uid(1),"final_payment"),scope);
 assert.equal(bindTenantTaxLifecycle(snapshot,null).taxLifecycle,undefined);
 assert.equal((bindTenantTaxLifecycle(snapshot,scope).taxLifecycle as any).activationId,uid(10));
 assert.throws(()=>bindTenantTaxLifecycle(snapshot,{...scope,connectedAccountId:"acct_B"}));
 await assert.rejects(()=>loadTenantTaxEligibility(db,uid(2),"final_payment"));
 await assert.rejects(()=>loadTenantTaxEligibility({rpc:async()=>({data:null,error:{}})},uid(1),"final_payment"));
});
test("tenant controls gate final-payment enqueue and claims without altering evidence",async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
 create function public.is_servonas_platform_admin() returns boolean language sql stable as $$ select auth.uid()='00000000-0000-0000-0000-000000000099'::uuid $$;
 create table businesses(id uuid primary key);
 create table bookings(id uuid primary key,business_id uuid,job_id uuid,tax_snapshot jsonb,tax_cents bigint,
  total_cents bigint,amount_paid_cents bigint,balance_due_cents bigint,status text,created_at timestamptz default now());
 create table invoices(id uuid primary key,business_id uuid,job_id uuid);
 create table payments(id uuid primary key,business_id uuid,booking_id uuid,job_id uuid,invoice_id uuid,
  provider text,provider_account_id text,provider_payment_intent_id text,status text,amount_cents bigint,
  refunded_amount_cents bigint default 0,payment_method_type text);
 create table payment_refunds(id uuid primary key,business_id uuid,payment_id uuid,status text,amount_cents bigint);
 create table business_payment_accounts(business_id uuid,provider text,provider_account_id text,charges_enabled boolean,onboarding_status text);
 create table booking_amendment_revisions(id uuid primary key,business_id uuid,booking_id uuid,amendment_id uuid,status text);
 create table booking_amendment_financial_adjustments(business_id uuid,booking_id uuid,revision_id uuid,amendment_id uuid,tax_adjustment_cents bigint);
 create table booking_amendment_financial_snapshots(business_id uuid,revision_id uuid,tax_snapshot jsonb);
 create table booking_amendments(id uuid primary key,business_id uuid,stripe_payment_intent_id text);
 `);
 for(const file of ["20261216000100_jira8_forward_tax_lifecycle.sql","20261216121628_jira8_final_payment_tax_recognition.sql","20261216163228_jira8_tenant_tax_activation.sql"])
  await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
 const q=async<T=any>(sql:string,args:any[]=[]) => (await db.query<T>(sql,args)).rows;
 await q("insert into businesses values ($1),($2)",[uid(1),uid(2)]);
 await q("insert into business_payment_accounts values ($1,'stripe','acct_A',true,'complete'),($2,'stripe','acct_B',true,'complete')",[uid(1),uid(2)]);
 assert.equal((await q<any>("select has_function_privilege('anon','admin_set_tax_lifecycle_tenant(uuid,text,timestamptz,text)','execute') ok"))[0].ok,false);
 assert.equal((await q<any>("select has_table_privilege('authenticated','tax_lifecycle_tenant_controls','insert') ok"))[0].ok,false);
 await q("select set_config('test.actor',$1,false)",[uid(2)]);
 await assert.rejects(()=>q("select admin_set_tax_lifecycle_global_pause(false,'test reason')"),/Platform administration/);
 await q("select set_config('test.actor',$1,false)",[uid(99)]);
 await assert.rejects(()=>q("select admin_set_tax_lifecycle_tenant($1,'activate',now()-interval '1 day','test reason')",[uid(1)]),/future/);
 await q("select admin_set_tax_lifecycle_tenant($1,'activate',clock_timestamp()+interval '100 milliseconds','approved pilot')",[uid(1)]);
 await new Promise(r=>setTimeout(r,150));
 const eligible=async(b:number)=>(await q<{e:any}>("select forward_tax_tenant_eligibility($1) e",[uid(b)]))[0].e;
 assert.equal(await eligible(1),null);
 await q("select admin_set_tax_lifecycle_global_pause(false,'approved pilot')");
 const e=await eligible(1);assert.equal(e.connectedAccountId,"acct_A");assert.equal(await eligible(2),null);
 const booking=async(n:number,b:number,old=false,scoped=true)=>{
  const ev={version:1,recognition:"final_payment",startAt:e.startAt,connectedAccountId:"acct_A",calculationId:"taxcalc_"+n,displayMode:"exclusive",taxCents:83,lines:[{reference:"rent",amountCents:1000,taxCents:83}],...(scoped?{businessId:e.businessId,activationId:e.activationId}:{})};
  await q("insert into bookings(id,business_id,tax_snapshot,tax_cents,total_cents,amount_paid_cents,balance_due_cents,status,created_at) values($1,$2,$3,83,1083,0,1083,'confirmed',$4)",[uid(n),uid(b),{taxLifecycle:ev},old?"2020-01-01":new Date().toISOString()]);
 };
 const pay=async(n:number,b:number,amount:number,account="acct_A")=>q("insert into payments(id,business_id,booking_id,provider,provider_account_id,status,amount_cents) values($1,$2,$3,'stripe',$4,'succeeded',$5)",[uid(n),uid(1),uid(b),account,amount]);
 const settle=async(n:number,paid:number)=>q("update bookings set amount_paid_cents=$2::bigint,balance_due_cents=1083::bigint-$2::bigint where id=$1",[uid(n),paid]);
 const count=async(n:number)=>(await q<{n:number}>("select count(*)::int n from stripe_tax_lifecycle_jobs where booking_id=$1",[uid(n)]))[0].n;
 await booking(3,1);await pay(30,3,300);await settle(3,300);assert.equal(await count(3),0);
 await pay(31,3,783);await settle(3,1083);assert.equal(await count(3),1);
 await settle(3,1083);assert.equal(await count(3),1);
 await booking(4,1,true);await pay(40,4,1083);await settle(4,1083);assert.equal(await count(4),0);
 await booking(5,1,false,false);await pay(50,5,1083);await settle(5,1083);assert.equal(await count(5),0);
 await booking(6,2);await settle(6,1083);assert.equal(await count(6),0);
 await booking(7,1);await pay(70,7,300);await settle(7,300);
 await q("select admin_set_tax_lifecycle_tenant($1,'pause',null,'pause pilot')",[uid(1)]);
 await pay(71,7,783);await settle(7,1083);assert.equal(await count(7),0);
 assert.equal((await q<{n:number}>("select count(*)::int n from claim_forward_tax_job()"))[0].n,0);
 assert.equal(await count(3),1);
 assert.ok((await q<{snapshot:any}>("select tax_snapshot snapshot from bookings where id=$1",[uid(7)]))[0].snapshot.taxLifecycle);
 await q("select admin_set_tax_lifecycle_tenant($1,'resume',null,'resume pilot')",[uid(1)]);
 await q("select admin_set_tax_lifecycle_global_pause(true,'emergency stop')");
 assert.equal((await q<{n:number}>("select count(*)::int n from claim_forward_tax_job()"))[0].n,0);
 await q("select admin_set_tax_lifecycle_global_pause(false,'resume processing')");
 await assert.rejects(()=>q("select admin_recheck_forward_tax_booking($1,$2,'review old')",[uid(1),uid(4)]),/not eligible/);
 await assert.rejects(()=>q("select admin_recheck_forward_tax_booking($1,$2,'review other')",[uid(2),uid(7)]),/not eligible/);
 await q("select admin_recheck_forward_tax_booking($1,$2,'recover paused payment')",[uid(1),uid(7)]);assert.equal(await count(7),1);
 await q("select admin_recheck_forward_tax_booking($1,$2,'duplicate recheck')",[uid(1),uid(7)]);assert.equal(await count(7),1);
 const claim=(await q<any>("select * from claim_forward_tax_job()"))[0];assert.equal(claim.booking_id,uid(3));
 assert.equal((await q<{ok:boolean}>("select authorize_forward_tax_job($1,$2) ok",[claim.id,claim.lease_token]))[0].ok,true);
 await q("update stripe_tax_lifecycle_jobs set status='posted',stripe_transaction_id='tax_original' where id=$1",[claim.id]);
 const amendment=(await q<any>("insert into stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,original_job_id,calculation_id,reference,payload,status) values($1,$2,'acct_A','amendment',$3,$4,'taxcalc_delta','amend_ref',$5,'pending') returning *",[uid(1),uid(3),uid(80),claim.id,{businessId:e.businessId,activationId:e.activationId,connectedAccountId:"acct_A"}]))[0];
 assert.equal((await q<any>("select forward_tax_job_eligible($1) ok",[amendment.id]))[0].ok,true);
 const refund=(await q<any>("insert into stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,original_job_id,reference,payload,status) values($1,$2,'acct_A','refund',$3,$4,'refund_ref','{}','review') returning *",[uid(1),uid(3),uid(81),amendment.id]))[0];
 assert.equal((await q<any>("select forward_tax_job_eligible($1) ok",[refund.id]))[0].ok,true);
 await q("select admin_set_tax_lifecycle_global_pause(true,'pause refund review')");
 await assert.rejects(()=>q("update stripe_tax_lifecycle_jobs set status='pending' where id=$1",[refund.id]),/paused/);
 await q("select admin_set_tax_lifecycle_global_pause(false,'resume refund review')");
 await q("update business_payment_accounts set provider_account_id='acct_changed' where business_id=$1",[uid(1)]);
 assert.equal((await q<any>("select forward_tax_job_eligible($1) ok",[claim.id]))[0].ok,false);
 await assert.rejects(()=>q("select admin_set_tax_lifecycle_tenant($1,'pause',null,'pause pilot')",[uid(2)]),/not enabled/);
 assert.ok((await q<{n:number}>("select count(*)::int n from tax_lifecycle_control_audit"))[0].n>=6);
 }finally{await db.close();}
});
test("paused worker never creates a Stripe transaction and expired calculations go to review",async()=>{
 const job={id:"j",business_id:"b",booking_id:"booking",connected_account_id:"acct_A",kind:"booking",reference:"ref",calculation_id:"taxcalc_1",original_job_id:null,lease_token:"lease",payload:{calculationId:"taxcalc_1",displayMode:"exclusive",taxCents:83,lines:[{reference:"rental",amountCents:1000,taxCents:83}]}} as TaxJob;
 const previous=process.env.STRIPE_TAX_LIFECYCLE_RECOGNITION;process.env.STRIPE_TAX_LIFECYCLE_RECOGNITION="final_payment";
 let calls=0,claimed=false,finished:any;
 const db={from:()=>({select:()=>({eq:()=>({eq:()=>({maybeSingle:async()=>({data:{provider_account_id:"acct_A"}})})})})}),rpc:async(name:string,args:any)=>{
  if(name==="authorize_forward_tax_job")return {data:!claimed,error:null};
  if(name==="claim_forward_tax_job"){if(claimed)return {data:[],error:null};return {data:[job],error:null};}
  if(name==="finish_forward_tax_job"){claimed=true;finished=args;return {data:true,error:null};}
  throw Error(name);
 }} as any;
 const stripe={tax:{transactions:{createFromCalculation:async()=>{calls++;throw {statusCode:400,type:"StripeInvalidRequestError"};}}}} as any;
 try{
  const paused={...db,rpc:async()=>({data:false,error:null})};
  await assert.rejects(()=>postTaxJob(job,paused,stripe),/authorization paused/);assert.equal(calls,0);
  assert.deepEqual(await drainTaxJobs(db,stripe),{posted:0,retry:0,review:1});assert.equal(calls,1);assert.equal(finished.p_status,"review");
 }finally{if(previous===undefined)delete process.env.STRIPE_TAX_LIFECYCLE_RECOGNITION;else process.env.STRIPE_TAX_LIFECYCLE_RECOGNITION=previous;}
});
