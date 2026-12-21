import test from "node:test";
import assert from "node:assert/strict";
import {rentalReplayConflict,validRentalProviderAmounts,rentalStripeFeeBreakdown,type RecordedRentalPayment,type RentalPaymentEvidence} from "../lib/rentalPaymentEvidence";
const evidence:RentalPaymentEvidence={businessId:"tenant",bookingId:"booking",customerId:"customer",jobId:"job",accountId:"acct",
 intentId:"pi",sessionId:"cs",chargeId:"ch",amount:10560,currency:"usd",method:"card",processingFee:336,platformFee:0,net:10224};
const payment:RecordedRentalPayment={business_id:"tenant",booking_id:"booking",customer_id:"customer",job_id:"job",invoice_id:null,
 provider_account_id:"acct",provider_payment_intent_id:"pi",provider_checkout_session_id:"cs",provider_charge_id:"ch",
 amount_cents:10560,status:"succeeded",currency:"USD",payment_purpose:"deposit",idempotency_key:"rental:acct:pi",
 payment_method_type:"card",processing_fee_cents:336,platform_fee_cents:0,net_amount_cents:10224};
test("replay requires every identity field, amount and provider fee to agree",()=>{
 assert.equal(rentalReplayConflict(payment,evidence),null);
 for(const field of ["business_id","booking_id","customer_id","job_id","invoice_id","provider_account_id","provider_payment_intent_id",
  "provider_checkout_session_id","provider_charge_id","status","currency","payment_purpose","idempotency_key","payment_method_type"] as const)
  assert.equal(rentalReplayConflict({...payment,[field]:"wrong"},evidence),"identity",field);
 assert.equal(rentalReplayConflict({...payment,amount_cents:10559},evidence),"amount");
 for(const field of ["processing_fee_cents","platform_fee_cents","net_amount_cents"] as const)
  assert.equal(rentalReplayConflict({...payment,[field]:0},evidence),field==="platform_fee_cents"?null:"fees",field);
 assert.equal(rentalReplayConflict({...payment,processing_fee_cents:0,net_amount_cents:10560},evidence),"fees");
});
test("provider evidence rejects mismatched amounts, currency and charge source",()=>{
 const x={amount:10560,intentAmount:10560,chargeAmount:10560,balanceAmount:10560,balanceNet:10224,processingFee:336,
  platformFee:0,currency:"usd",intentCurrency:"usd",chargeCurrency:"usd",balanceCurrency:"usd",chargePaid:true,chargeSourceMatches:true};
 assert.equal(validRentalProviderAmounts(x),true);
 for(const change of [{intentAmount:1},{chargeAmount:1},{balanceAmount:1},{balanceNet:10560},{chargePaid:false},
  {chargeSourceMatches:false},{balanceCurrency:"eur"},{processingFee:0}])assert.equal(validRentalProviderAmounts({...x,...change}),false);
});

test("Stripe fee breakdown separates application fees without double counting",()=>{
 const base={amount:10560,fee:836,net:9724,applicationFee:500,currency:"usd",
  details:[{amount:336,currency:"usd",type:"stripe_fee"},{amount:500,currency:"usd",type:"application_fee"}]};
 assert.deepEqual(rentalStripeFeeBreakdown(base),{processing:336,platform:500,net:9724});
 assert.equal(rentalStripeFeeBreakdown({...base,applicationFee:400}),null);
 assert.equal(rentalStripeFeeBreakdown({...base,details:null}),null);
 assert.deepEqual(rentalStripeFeeBreakdown({...base,fee:336,net:10224,applicationFee:0,details:null}),{processing:336,platform:0,net:10224});
});
