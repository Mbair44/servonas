import test from "node:test";
import assert from "node:assert/strict";
import {reviewLegacyPaidHold,type LegacyHoldEvidence} from "../lib/bookingManage/legacyPaidHoldReview";
import {assessSmartUpsellCompatibility} from "../lib/bookingManage/smartUpsellCompatibility";
import {calculateSmartUpsellPrice} from "../lib/smartUpsells";

const evidence:LegacyHoldEvidence={status:"payment_processing",requiredPaymentCents:5000,
 bookingRevision:"v1",currentBookingRevision:"v1",currency:"USD",providerCurrency:"USD",
 providerPaymentId:"synthetic-payment",providerAmountCents:5000,providerStatus:"succeeded",
 ledgerPaymentId:"synthetic-payment",ledgerAmountCents:5000,appliedRevisionId:null};
test("legacy hold review is read-only and never authorizes a financial action",()=>{
 const cases:Array<[Partial<LegacyHoldEvidence>,string]>=[
  [{},"paid_revision_review"],[{currentBookingRevision:"v2"},"paid_revision_review"],
  [{ledgerPaymentId:null,ledgerAmountCents:null},"paid_revision_review"],
  [{providerAmountCents:4999},"evidence_review"],[{providerCurrency:"CAD"},"evidence_review"],
  [{ledgerPaymentId:"other"},"evidence_review"],[{providerStatus:"processing"},"evidence_review"],
  [{providerPaymentId:null,ledgerPaymentId:null},"unpaid_review"],
  [{status:"applied"},"evidence_review"],[{status:"applied",appliedRevisionId:"revision"},"already_applied"]
 ];
 for(const [change,expected] of cases){
  const input={...evidence,...change},before=JSON.stringify(input),review=reviewLegacyPaidHold(input);
  assert.equal(review.disposition,expected);assert.equal(review.requiresOwnerApproval,true);
  assert.equal(JSON.stringify(input),before);
 }
});
test("Smart Upsell review preserves canonical price, tax and deposit terms",()=>{
 const quote={originalPriceCents:18500,discountBasisPoints:5000,depositBasisPoints:5000,
  taxCents:760,taxSnapshot:{version:1}};
 const saved=calculateSmartUpsellPrice(quote);
 const input={quote,saved,inventoryAvailable:true,bookingRevision:"v1",currentRevision:"v1"};
 const result=assessSmartUpsellCompatibility(input);
 assert.equal(result.quote.discountedPriceCents,9250);
 assert.equal(result.quote.depositCents,4625);
 assert.equal(result.quote.remainingBalanceIncrementCents,5385);
 assert.equal(result.eligibleForReview,true);assert.equal(result.checkoutAuthorized,false);
 for(const change of [{inventoryAvailable:false},{currentRevision:"v2"},{saved:{...saved,taxCents:761}}]){
  assert.equal(assessSmartUpsellCompatibility({...input,...change}).eligibleForReview,false);
 }
});
