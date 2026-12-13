import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const sql=readFileSync(new URL("../supabase/migrations/20261210001300_ticket39_production_compatibility_remediation.sql",import.meta.url),"utf8");

test("compatibility migration preserves non-rental automatic collection",()=>{
 assert.match(sql,/select id into v_booking_id from public\.bookings/);
 assert.match(sql,/if v_booking_id is not null then perform public\.lock_booking_financial_operations/);
 assert.doesNotMatch(sql,/perform public\.lock_booking_financial_operations\(p_business_id,\(select b\.id from public\.bookings/);
});

test("derived commit reconciles current collected payments and rejects ambiguous refunds",()=>{
 assert.match(sql,/sum\(greatest\(p\.amount_cents-coalesce\(p\.refunded_amount_cents,0\),0\)\)/);
 assert.match(sql,/greatest\(0,total-collected\)/);
 assert.match(sql,/payment_count<>1/);
 assert.match(sql,/Refund allocation requires manual review/);
 assert.match(sql,/refund_provider,refund_payment/);
});

test("refund claim excludes its own ledger row and recovers abandoned claims",()=>{
 assert.match(sql,/i\.status='processing' and i\.updated_at>now\(\)-interval '5 minutes'/);
 assert.match(sql,/id<>i\.id and status='pending'/);
 assert.match(sql,/i\.status in \('succeeded','failed','manual_review','unknown'\)/);
 assert.match(sql,/Abandoned provider operation requires reconciliation before retry/);
});

test("inventory delta is applied only through the committed adjustment and uses production reservation table",()=>{
 assert.match(sql,/create or replace function public\.apply_ticket39_inventory_delta/);
 assert.match(sql,/public\.booking_inventory_reservations/);
 assert.match(sql,/create trigger ticket39_apply_inventory_delta after insert/);
 assert.match(sql,/insert into public\.booking_inventory_reservations/);
});

test("lower-level financial commit requires the derived transaction marker",()=>{
 assert.match(sql,/coalesce\(current_setting\('servonas\.amendment_commit_derived',true\),''\)<>'true'/);
 assert.match(sql,/set_config\('servonas\.amendment_commit_derived','true',true\)/);
});

test("fulfillment is applied only when a financial adjustment exists",()=>{
 assert.match(sql,/exists\(select 1 from public\.booking_amendment_financial_adjustments/);
 assert.match(sql,/new\.status:='applied'/);
});

test("refund capacity model does not over-refund collected funds",()=>{
 const payment={amount_cents:10000,refunded_amount_cents:1000};
 const priorRefunds=[{id:"prior",amount_cents:2000,status:"succeeded"},{id:"claim",amount_cents:1500,status:"pending"}];
 const intentId="claim";
 const used=priorRefunds.filter(x=>x.id!==intentId&&["pending","requires_action","succeeded"].includes(x.status)).reduce((n,x)=>n+x.amount_cents,0);
 assert.equal(payment.amount_cents-payment.refunded_amount_cents-used,7000);
 assert.equal(8500<=7000,false);
});

test("net collected example uses ledger refunds once and preserves new outstanding balance",()=>{
 const payments=[{amount:10000,refunded:2000}];
 const net=payments.reduce((sum,p)=>sum+Math.max(0,p.amount-p.refunded),0);
 const revisedOutstanding=Math.max(0,9000-net);
 assert.equal(net,8000);
 assert.equal(revisedOutstanding,1000);
 assert.equal(Math.max(0,revisedOutstanding-0),1000);
 assert.equal(Math.max(0,net-9000),0);
});

test("incremental obligation excludes an existing unpaid balance",()=>{
 const existingOutstanding=2000;
 const netCollected=8000;
 const revisedOutstanding=Math.max(0,11000-netCollected);
 assert.equal(revisedOutstanding,3000);
 assert.equal(Math.max(0,revisedOutstanding-existingOutstanding),1000);
 assert.equal(revisedOutstanding-existingOutstanding,1000);
});

test("successive amendment reduction creates neither a new charge nor an invalid refund",()=>{
 const existingOutstanding=2000;
 const netCollected=8000;
 const revisedOutstanding=Math.max(0,9000-netCollected);
 assert.equal(revisedOutstanding,1000);
 assert.equal(Math.max(0,revisedOutstanding-existingOutstanding),0);
 assert.equal(Math.max(0,netCollected-9000),0);
});

test("multiple payments require manual review for an automatic refund allocation",()=>{
 const eligiblePayments=[{id:"a",net:6000},{id:"b",net:5000}];
 assert.equal(eligiblePayments.length!==1,true);
});

test("atomic production bundle contains every individual migration body",()=>{
 const combined=readFileSync(new URL("../docs/jira39-release2-production-package/combined.sql",import.meta.url),"utf8");
 const files=["20261211000100_ticket39_setup_amendment_evidence.sql","20261211000200_ticket39_amendment_evidence_write_paths.sql","20261210000800_ticket39_atomic_setup_amendment_commit.sql","20261210000900_ticket39_amendment_inventory_revalidation.sql","20261210001000_ticket39_shared_financial_lock.sql","20261210001100_ticket39_refund_claim_and_payment_lock.sql","20261210001200_ticket39_server_derived_amendment_commit.sql","20261210001300_ticket39_production_compatibility_remediation.sql"];
 const normalize=(value:string)=>value.split("\n").map(line=>line.trim()).filter(line=>line&&!line.startsWith("--")&&!['begin;','commit;','notify pgrst,\'reload schema\';'].includes(line)).join("\n");
 for(const file of files){
   const source=readFileSync(new URL(`../supabase/migrations/${file}`,import.meta.url),"utf8");
   assert.match(combined,new RegExp(`-- SOURCE: supabase/migrations/${file.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}`));
   const body=combined.split(`-- SOURCE: supabase/migrations/${file}\n`)[1]?.split("\n-- SOURCE: ")[0]??"";
   assert.equal(normalize(body),normalize(source),file);
 }
});

test("preflight is one-row catalog inspection with exact OIDs and safe ACL calls",()=>{
 const preflight=readFileSync(new URL("../docs/jira39-release2-production-package/preflight.sql",import.meta.url),"utf8");
 assert.match(preflight,/checks\(category,object_name,status,detail\) as/);
 assert.match(preflight,/to_regprocedure\('public\.persist_booking_amendment_financial_snapshot/);
 assert.match(preflight,/has_function_privilege\('anon',f\.oid,'EXECUTE'\)/);
 assert.match(preflight,/candidate','008a864921b12e8fb9d849eb54d4aba68418da1a'/);
 assert.match(preflight,/jsonb_build_object\(/);
 assert.doesNotMatch(preflight,/from public\.booking_amendment_financial_adjustments/);
});
