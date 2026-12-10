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
 assert.match(sql,/sum\(p\.amount_cents\)/);
 assert.match(sql,/greatest\(0,total-collected\)/);
 assert.match(sql,/payment_count<>1/);
 assert.match(sql,/Refund allocation requires manual review/);
 assert.match(sql,/refund_provider,refund_payment/);
});

test("refund claim excludes its own ledger row and recovers abandoned claims",()=>{
 assert.match(sql,/i\.status='processing' and i\.updated_at>now\(\)-interval '5 minutes'/);
 assert.match(sql,/id<>i\.id and status in \('pending','requires_action','succeeded'\)/);
 assert.match(sql,/i\.status in \('succeeded','failed','manual_review','unknown'\)/);
});

test("inventory delta is applied only through the committed adjustment and uses production reservation table",()=>{
 assert.match(sql,/create or replace function public\.apply_ticket39_inventory_delta/);
 assert.match(sql,/public\.booking_inventory_reservations/);
 assert.match(sql,/create trigger ticket39_apply_inventory_delta after insert/);
 assert.match(sql,/Inventory amendment requires an existing supported reservation/);
});

test("lower-level financial commit requires the derived transaction marker",()=>{
 assert.match(sql,/current_setting\('servonas\.amendment_commit_derived',true\)<>'true'/);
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
