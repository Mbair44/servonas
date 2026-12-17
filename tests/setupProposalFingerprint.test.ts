import test from "node:test";
import assert from "node:assert/strict";
import {setupProposalFingerprint} from "../lib/bookingManage/setupProposalFingerprint";

const table="39000000-0000-4000-8000-000000000001",chair="39000000-0000-4000-8000-000000000002";
function quote(calculationId:string){
 const breakdown={amount:125,taxable_amount:1500,taxability_reason:"standard_rated",jurisdiction:{country:"US",state:"AZ",level:"state",display_name:"Arizona"},tax_rate_details:{percentage_decimal:"8.3",tax_type:"sales_tax"}};
 const providerDetails={id:`taxline_${calculationId}`,calculation:calculationId,reference:`rental_setup_service:product:${table}`,tax_code:"txcd_10000000",amount_tax:125,tax_breakdown:[breakdown]};
 const taxLifecycleAmendment={version:1,recognition:"final_payment",startAt:"2026-12-16T00:00:00Z",businessId:"tenant",activationId:"activation",connectedAccountId:"acct_tenant",calculationId,displayMode:"exclusive",taxCents:125,lines:[{reference:`rental_setup_service:product:${table}`,amountCents:1500,taxCents:125}]};
 return {businessId:"tenant",bookingId:"booking",base:"2026-12-16T20:00:00Z",
  proposedSetup:{version:2,serviceId:"rental_setup_service",selected:true,feeCents:1500,minimumChargeAdjustmentCents:300,selectionFingerprint:"selection",selectedProducts:[{inventoryItemId:table,quantity:4,unitRateCents:300},{inventoryItemId:chair,quantity:6,unitRateCents:50}],invoiceLineAllocations:[{id:`rental_setup:${table}:0`,productId:table,quantity:4,grossCents:1200,discountCents:0,netCents:1200,taxCents:125,taxProviderMetadata:providerDetails},{id:`rental_setup:${chair}:1`,productId:chair,quantity:6,grossCents:300,discountCents:0,netCents:300,taxCents:0,taxProviderMetadata:null}]},
  originalFinancial:{subtotal_cents:10000,discount_cents:0,tax_cents:0,total_cents:10000,amount_paid_cents:0,balance_due_cents:10000,tax_snapshot:{version:1,lines:[{id:"rental",amountCents:10000,taxCents:0}]}},
  proposedFinancial:{subtotal_cents:11500,discount_cents:0,tax_cents:125,total_cents:11625,balance_due_cents:11625},
  proposedTaxSnapshot:{version:2,settings:{taxEnabled:true,calculationMethod:"automatic",displayMode:"exclusive"},customerExempt:false,calculatedAt:new Date().toISOString(),calculationId,providerMetadata:{connectedAccountId:"acct_tenant",expires_at:Date.now()/1000+1800},taxLifecycleAmendment,
   lines:[{id:"rental",amountCents:10000,discountCents:0,taxCents:0,taxable:true,taxCode:"txcd_99999999"},{id:`rental_setup_service:product:${table}`,amountCents:1500,discountCents:0,taxCents:125,taxableBasisCents:1500,taxable:true,taxCode:"txcd_10000000",providerDetails}]}};
}
const fingerprint=(value:ReturnType<typeof quote>)=>setupProposalFingerprint(value);

test("new Stripe calculation and expiry metadata preserve an equivalent automatic-tax proposal",()=>{
 const first=quote("taxcalc_preview"),second=quote("taxcalc_save");
 second.proposedTaxSnapshot.calculatedAt="2026-12-16T20:05:00Z";
 second.proposedSetup.selectedProducts.reverse();
 second.proposedSetup.invoiceLineAllocations.reverse();
 second.proposedTaxSnapshot.lines.reverse();
 assert.equal(fingerprint(first),fingerprint(second));
 assert.equal(second.proposedTaxSnapshot.calculationId,"taxcalc_save");
});

test("material tax, setup, discount, payment, lifecycle and booking changes require another preview",()=>{
 const original=fingerprint(quote("taxcalc_preview"));
 const changed=[
  (q:ReturnType<typeof quote>)=>{q.proposedTaxSnapshot.lines[1].taxCents=126;},
  (q:ReturnType<typeof quote>)=>{q.proposedTaxSnapshot.lines[1].taxCode="txcd_20000000";},
  (q:ReturnType<typeof quote>)=>{q.proposedTaxSnapshot.lines[1].providerDetails!.tax_breakdown[0].jurisdiction.state="CA";},
  (q:ReturnType<typeof quote>)=>{q.proposedTaxSnapshot.lines[1].providerDetails!.tax_breakdown[0].taxability_reason="product_exempt";},
  (q:ReturnType<typeof quote>)=>{q.proposedSetup.selectedProducts[0].quantity=5;},
  (q:ReturnType<typeof quote>)=>{q.proposedSetup.selectionFingerprint="changed-inventory";},
  (q:ReturnType<typeof quote>)=>{q.proposedFinancial.discount_cents=100;},
  (q:ReturnType<typeof quote>)=>{q.originalFinancial.amount_paid_cents=500;},
  (q:ReturnType<typeof quote>)=>{q.proposedTaxSnapshot.taxLifecycleAmendment.activationId="other";},
  (q:ReturnType<typeof quote>)=>{q.base="2026-12-16T20:06:00Z";},
  (q:ReturnType<typeof quote>)=>{q.businessId="other-tenant";},
 ];
 for(const change of changed){const candidate=quote("taxcalc_save");change(candidate);assert.notEqual(fingerprint(candidate),original);}
});

test("manual-tax proposal remains stable without provider identifiers but rejects changed tax",()=>{
 const first=quote("none"),second=quote("none");
 for(const value of [first,second]){
  value.proposedTaxSnapshot.settings.calculationMethod="manual";
  value.proposedTaxSnapshot.calculationId="";
  value.proposedTaxSnapshot.lines[1].providerDetails=undefined;
  value.proposedSetup.invoiceLineAllocations[0].taxProviderMetadata=null;
 }
 assert.equal(fingerprint(first),fingerprint(second));
 second.proposedTaxSnapshot.lines[1].taxCents=124;
 assert.notEqual(fingerprint(first),fingerprint(second));
});
