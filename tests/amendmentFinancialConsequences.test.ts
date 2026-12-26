import test from "node:test";
import assert from "node:assert/strict";
import {amendmentFinancialConsequences} from "../lib/bookingManage/amendmentFinancialConsequences";
for(const [name,paid,unpaid,refund] of [
 ["$24 reduction with $24 unpaid",7600,2400,0],
 ["$24 reduction with $10 unpaid",9000,1000,1400],
 ["$24 reduction when fully paid",10000,0,2400],
] as const){
 test(name,()=>{
  const result=amendmentFinancialConsequences({originalTotalCents:10000,newTotalCents:7600,amountPaidCents:paid,refundedCents:0});
  assert.equal(result.originalUnpaidCents,unpaid);
  assert.equal(result.unpaidReductionCents,Math.min(2400,unpaid));
  assert.equal(result.revisedUnpaidCents,0);
  assert.equal(result.eligibleRefundCents,refund);
 });
}
test("prior refunded funds cannot be offered again",()=>{
 const result=amendmentFinancialConsequences({originalTotalCents:10000,newTotalCents:7600,amountPaidCents:10000,refundedCents:1000});
 assert.equal(result.eligibleRefundCents,1400);
});

test("a replacement is assessed on its combined final total",()=>{
 const removedTotal=7000,addedTotal=3500,paid=8000;
 assert.equal(amendmentFinancialConsequences({originalTotalCents:10000,newTotalCents:removedTotal,amountPaidCents:paid,refundedCents:0}).eligibleRefundCents,1000);
 const combined=amendmentFinancialConsequences({originalTotalCents:10000,newTotalCents:removedTotal+addedTotal,amountPaidCents:paid,refundedCents:0});
 assert.equal(combined.eligibleRefundCents,0);assert.equal(combined.revisedUnpaidCents,2500);
});
