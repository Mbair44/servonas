import test from "node:test";
import assert from "node:assert/strict";
import {effectiveBookingObligation} from "../lib/bookingManage/effectiveObligation.ts";

const base={subtotalCents:10000,discountCents:0,taxCents:800,totalCents:10800,amountPaidCents:5400,refundedCents:0};
test("ignores staged and rejected adjustments",()=>{
 const result=effectiveBookingObligation({base,adjustments:[{status:"staged",totalDeltaCents:5000},{status:"rejected",totalDeltaCents:5000}]});
 assert.equal(result.totalCents,10800); assert.equal(result.balanceDueCents,5400);
});
test("successive committed amendments reconcile from the accepted effective state",()=>{
 const result=effectiveBookingObligation({base,adjustments:[{status:"committed",subtotalDeltaCents:1000,taxDeltaCents:80,totalDeltaCents:1080},{status:"committed",subtotalDeltaCents:-200,taxDeltaCents:-16,totalDeltaCents:-216}]});
 assert.deepEqual(result,{subtotalCents:10800,discountCents:0,taxCents:864,totalCents:11664,amountPaidCents:5400,refundedCents:0,balanceDueCents:6264,collectableBalanceCents:6264,refundableOverpaymentCents:0});
});
test("never collects refunded money and exposes only true overpayment",()=>{
 const result=effectiveBookingObligation({base:{...base,amountPaidCents:12000,refundedCents:500},adjustments:[]});
 assert.equal(result.balanceDueCents,0); assert.equal(result.refundableOverpaymentCents,700);
});
