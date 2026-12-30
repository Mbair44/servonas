import {test} from "node:test";
import assert from "node:assert/strict";
import {validRentalGross,rentalStripeFeeBreakdown,rentalReplayConflict} from "../lib/rentalPaymentEvidence.ts";
const gross={amount:7000,intentAmount:7000,chargeAmount:7000,currency:"usd",intentCurrency:"usd",
 chargeCurrency:"usd",chargePaid:true,chargeIntentMatches:true,refundedAmount:0,refunded:false};
test("verified gross is independent of delayed fee evidence",()=>{
 assert.equal(validRentalGross(gross),true);
 assert.equal(rentalStripeFeeBreakdown({amount:7000,fee:233,net:6767,applicationFee:0,currency:"usd",details:null})?.processing,233);
});
test("gross verification rejects refunds, identity and amount conflicts",()=>{
 for(const change of [{refunded:true},{refundedAmount:1},{chargeIntentMatches:false},{chargePaid:false},
  {intentAmount:6999},{currency:"eur"}])assert.equal(validRentalGross({...gross,...change}),false);
});
test("ambiguous fee breakdown remains unresolved",()=>{
 assert.equal(rentalStripeFeeBreakdown({amount:7000,fee:233,net:6767,applicationFee:50,currency:"usd",
  details:[{amount:233,currency:"usd",type:"stripe_fee"}]}),null);
});
test("pending ledger replay preserves identity and nullable fees",()=>{
 const p={business_id:"b",booking_id:"r",customer_id:null,job_id:null,invoice_id:null,provider_account_id:"a",
 provider_payment_intent_id:"pi",provider_checkout_session_id:"cs",provider_charge_id:"ch",amount_cents:7000,
 status:"succeeded",currency:"USD",payment_purpose:"deposit",idempotency_key:"rental:a:pi",payment_method_type:"card",
 processing_fee_cents:null,platform_fee_cents:null,net_amount_cents:null};
 const e={businessId:"b",bookingId:"r",customerId:null,jobId:null,accountId:"a",intentId:"pi",sessionId:"cs",
 chargeId:"ch",amount:7000,currency:"USD",method:"card",processingFee:null,platformFee:null,net:null};
 assert.equal(rentalReplayConflict(p,e),null);
 assert.equal(rentalReplayConflict(p,{...e,businessId:"other"}),"identity");
});
