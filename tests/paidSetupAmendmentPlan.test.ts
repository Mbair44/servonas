import test from "node:test";
import assert from "node:assert/strict";
import {preparePaidSetupAmendmentPlan} from "../lib/bookingManage/paidSetupAmendmentPlan.ts";

const oldTax={version:1,lines:[{id:"rental",taxCents:0}]};
const tax=(taxCents=0)=>({version:2,lines:[{id:"rental",taxCents}]});
const booking={businessId:"tenant",bookingId:"booking",jobId:"job",totalCents:10000,amountPaidCents:5000,refundedCents:0,balanceDueCents:5000,taxCents:0,taxSnapshot:oldTax};
const payment={id:"payment",businessId:"tenant",bookingId:"booking",jobId:"job",status:"succeeded",amountCents:5000,refundedCents:0};
const base={booking,acceptedOriginalTaxSnapshot:oldTax,proposed:{totalCents:11500,taxCents:0,taxSnapshot:tax()},payments:[payment],pendingRefundCents:0,invoices:[]};

test("partially paid setup addition keeps collected funds and requires acceptance for the increase",()=>{
 const plan=preparePaidSetupAmendmentPlan(base);
 assert.equal(plan.netCollectedCents,5000);
 assert.equal(plan.originalOutstandingCents,5000);
 assert.equal(plan.revisedOutstandingCents,6500);
 assert.equal(plan.additionalAmountDueCents,1500);
 assert.equal(plan.customerAcceptanceRequired,true);
 assert.equal(plan.renewedCollectionAuthorizationRequired,true);
 assert.equal(plan.paidExecutionEnabled,false);
});

test("setup removal reduces outstanding first and identifies overpayment without refund dispatch",()=>{
 const reduced=preparePaidSetupAmendmentPlan({...base,proposed:{totalCents:4500,taxCents:0,taxSnapshot:tax()}});
 assert.equal(reduced.revisedOutstandingCents,0);
 assert.equal(reduced.collectedOverpaymentCents,500);
 assert.equal(reduced.additionalAmountDueCents,0);
 assert.equal(reduced.customerAcceptanceRequired,true);
 assert.equal(reduced.manualFinancialReviewRequired,true);
 assert.equal(reduced.refundDispatchAllowed,false);
 const fullyPaid=preparePaidSetupAmendmentPlan({...base,booking:{...booking,amountPaidCents:10000,balanceDueCents:0},payments:[{...payment,amountCents:10000}],proposed:{totalCents:12400,taxCents:0,taxSnapshot:tax()}});
 assert.equal(fullyPaid.additionalAmountDueCents,2400);
 assert.equal(fullyPaid.customerAcceptanceRequired,true);
});

test("previous refunds remain historical and require manual financial review",()=>{
 const reviewed=preparePaidSetupAmendmentPlan({...base,booking:{...booking,refundedCents:1000,balanceDueCents:6000},payments:[{...payment,status:"partially_refunded",refundedCents:1000}]});
 assert.equal(reviewed.netCollectedCents,4000);
 assert.equal(reviewed.revisedOutstandingCents,7500);
 assert.equal(reviewed.manualFinancialReviewRequired,true);
 assert.equal(reviewed.refundDispatchAllowed,false);
});

test("paid invoices retain identity and require an adjustment document",()=>{
 const invoice={id:"invoice",businessId:"tenant",jobId:"job",status:"partially_paid",isDeleted:false,totalCents:10000,amountPaidCents:5000,balanceDueCents:5000};
 const plan=preparePaidSetupAmendmentPlan({...base,invoices:[invoice]});
 assert.equal(plan.invoiceId,"invoice");
 assert.equal(plan.invoiceAction,"preserve_and_issue_adjustment");
 assert.deepEqual(base.payments,[payment]);
});

test("stale tax, concurrent payments, refund claims, duplicate and cross-tenant evidence fail closed",()=>{
 const invalid=[
  [{...base,acceptedOriginalTaxSnapshot:{version:1,lines:[]}},/tax evidence is stale/],
  [{...base,proposed:{totalCents:11500,taxCents:10,taxSnapshot:tax()}},/tax lines do not reconcile/],
  [{...base,payments:[{...payment,amountCents:6000}]},/ledger changed/],
  [{...base,payments:[{...payment,status:"pending"}]},/concurrent or unsupported payment/],
  [{...base,payments:[payment,payment]},/Payment identity/],
  [{...base,payments:[{...payment,businessId:"other"}]},/Payment identity/],
  [{...base,pendingRefundCents:100},/pending refund claim/],
  [{...base,invoices:[{id:"invoice",businessId:"tenant",jobId:"job",status:"paid",isDeleted:false,totalCents:10000,amountPaidCents:0,balanceDueCents:10000}]},/invoice and booking payments/],
 ] as const;
 for(const [input,pattern] of invalid)assert.throws(()=>preparePaidSetupAmendmentPlan(input as typeof base),pattern);
});
