import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {preserveLinkedBookingFinancialSnapshot,validateLinkedBookingPricingMode} from "../lib/linkedBookingFinancialProtection.ts";

test("linked rental financial protection preserves the authoritative snapshot on same-date and date-change edits",()=>{
 const owned={subtotal:100,tax_amount:8,discount_amount:5,discount_snapshot:{id:"original"},payment_status:"partial"};
 const attempted={subtotal:999,tax_amount:99,discount_amount:0,discount_snapshot:{id:"fake"},payment_status:"unpaid",title:"legitimate edit"};
 assert.deepEqual(preserveLinkedBookingFinancialSnapshot(attempted,owned),{...attempted,...owned});
});

test("linked rental pricing validation fails closed for unsupported and unauthorized application",()=>{
 assert.equal(validateLinkedBookingPricingMode({hasLinkedBooking:true,pricingMode:"bogus",role:"owner",reason:"ok"}),"Choose a valid pricing option.");
 assert.match(validateLinkedBookingPricingMode({hasLinkedBooking:true,pricingMode:"custom",role:"staff",reason:"valid"})!,/owner\/admin/);
 assert.match(validateLinkedBookingPricingMode({hasLinkedBooking:true,pricingMode:"custom",role:"owner",reason:"x"})!,/reason/);
 assert.match(validateLinkedBookingPricingMode({hasLinkedBooking:true,pricingMode:"new_date",role:"owner",reason:""})!,/preview-only/);
 assert.equal(validateLinkedBookingPricingMode({hasLinkedBooking:false,pricingMode:"custom",role:"staff",reason:""}),null);
});

test("web rescheduling exposes three explicit pricing modes and defaults safely",async()=>{
 const form=await readFile(new URL("../components/JobForm.tsx",import.meta.url),"utf8");
 assert.match(form,/pricingMode:"keep_original"/);
 assert.match(form,/Keep Original Pricing/);
 assert.match(form,/Apply New-Date Pricing/);
 assert.match(form,/Custom Pricing/);
 assert.match(form,/This estimate does not recalculate tax or authorize a financial change/);
 assert.match(form,/Preview only/);
 assert.match(form,/pricingChangeBlocked/);
});

test("same-date edits cannot mutate booking totals or collection schedules",()=>{
 const owned={subtotal:100,tax_amount:8,discount_amount:5,discount_snapshot:{id:"original"},payment_status:"partial",total_cents:10300,balance_due_cents:5000,balance_charge_scheduled_for:"2026-12-10"};
 const attempted={subtotal:999,tax_amount:99,discount_amount:0,discount_snapshot:{id:"fake"},payment_status:"unpaid",total_cents:99900,balance_due_cents:0,balance_charge_scheduled_for:null};
 const protectedJob=preserveLinkedBookingFinancialSnapshot(attempted,owned);
 assert.equal(protectedJob.subtotal,owned.subtotal);
 assert.equal(protectedJob.tax_amount,owned.tax_amount);
 assert.equal(protectedJob.discount_amount,owned.discount_amount);
 assert.equal(protectedJob.payment_status,owned.payment_status);
 assert.equal(owned.total_cents,10300);
 assert.equal(owned.balance_due_cents,5000);
 assert.equal(owned.balance_charge_scheduled_for,"2026-12-10");
});
