/** Read-only triage for synthetic or separately authorized sanitized evidence.
 * No provider calls, ledger writes, refunds or amendment transitions occur. */
export type LegacyHoldEvidence = {
 status:string; requiredPaymentCents:number; bookingRevision:string|null;
 currentBookingRevision:string|null; currency:string; providerCurrency:string|null;
 providerPaymentId:string|null; providerAmountCents:number|null; providerStatus:string|null;
 ledgerPaymentId:string|null; ledgerAmountCents:number|null; appliedRevisionId:string|null;
};
export type LegacyHoldReview = {
 disposition:"already_applied"|"unpaid_review"|"paid_revision_review"|"evidence_review";
 reasons:string[]; requiresOwnerApproval:true;
};
export function reviewLegacyPaidHold(e:LegacyHoldEvidence):LegacyHoldReview {
 const result=(disposition:LegacyHoldReview["disposition"],...reasons:string[]):LegacyHoldReview=>
  ({disposition,reasons,requiresOwnerApproval:true});
 if(!Number.isSafeInteger(e.requiredPaymentCents)||e.requiredPaymentCents<0)
  return result("evidence_review","Invalid required amount.");
 if(e.status==="applied") {
  return e.appliedRevisionId?result("already_applied","Verify the committed revision and ledger before closure."):
   result("evidence_review","Applied status lacks a linked financial revision.");
 }
 if(!e.providerPaymentId && !e.ledgerPaymentId)
  return result("unpaid_review","Verify provider and hold status before any disposition.");
 if(!e.providerPaymentId||e.providerStatus!=="succeeded"||e.providerAmountCents!==e.requiredPaymentCents||
    !e.currency||e.providerCurrency!==e.currency||
    (e.ledgerPaymentId!==null&&(e.ledgerPaymentId!==e.providerPaymentId||e.ledgerAmountCents!==e.requiredPaymentCents)))
  return result("evidence_review","Payment evidence is incomplete or inconsistent.");
 const reasons=["Verify the payment ledger and reconstruct a fresh authorized #39/#136 proposal."];
 if(!e.ledgerPaymentId)reasons.push("Confirm whether the successful payment was recorded in the ledger.");
 if(!e.bookingRevision||e.bookingRevision!==e.currentBookingRevision)
  reasons.push("Booking revision changed or is missing. Reprice and obtain fresh acceptance.");
 else reasons.push("Revalidate inventory, tax, consent and the shared financial lock before any commit.");
 return result("paid_revision_review",...reasons);
}
