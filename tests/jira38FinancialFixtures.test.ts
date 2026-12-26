import test from "node:test";
import assert from "node:assert/strict";
import {tenantFixture} from "./mixedCheckoutTenantFixture.test";
import {issueMixedCheckoutIdentity,acceptServerMixedCheckout} from "../lib/mixedCheckoutIdentity";

const tenant="00000000-0000-4000-8000-000000000001";
const packageId="00000000-0000-4000-8000-000000000002";
for(const [city,miles,delivery,total,deposit,balance] of [
 ["Gilbert",15,2500,7915,3750,4165],["Chandler",19,2500,7915,3750,4165],
 ["Mesa",25,5000,10415,5000,5415],["Queen Creek",29,5000,10415,5000,5415]
] as const){
 test("Jira 38 "+city+" authoritative financial fixture",async()=>{
  const fixture=tenantFixture({packagePriceCents:5000,singleComponent:true,taxRateBasisPoints:830,deliveryMiles:miles,
   deliveryRules:[{id:"rule",active:true,categories:["Tables"],minimum_rental_subtotal_cents:4000,
    delivery_fee_override_cents:0,zone_overrides:{"20":2500,"30":5000,"40":10000,"50":15000,"75":20000}}]});
  const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city,state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},{
   start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",selections:[{kind:"package",id:packageId,quantity:1}]
  });
  assert.deepEqual([quote.rentalSubtotalCents,quote.deliveryFeeCents,quote.taxCents,quote.totalCents,quote.depositCents,quote.remainingBalanceCents],
   [5000,delivery,415,total,deposit,balance]);
  assert.equal(quote.snapshot.lines.find((line:any)=>line.id==="delivery")?.taxable,false);
  assert.equal(quote.paymentAllocation.expectedPaymentCents,deposit);
  assert.equal(quote.paymentAllocation.eligibleTaxCents,0);
  let saved:any;
  (fixture.db as any).rpc=async(name:string,params:any)=>{
   assert.equal(name,"accept_mixed_checkout_quote");saved=params.p_quote;
   return {data:{status:"pending_payment",booking_id:"fixture"},error:null};
  };
  const context={businessId:tenant,verifiedCheckoutSessionId:"00000000-0000-4000-8000-000000000099",expiresAt:Date.now()+60000};
  const accepted={window:{address:"123 Main",city,zipCode:"85201"},quote,account:"acct_fixture"};
  const secret="fixture-secret-at-least-thirty-two-bytes";
  await acceptServerMixedCheckout(fixture.db,secret,context,accepted,issueMixedCheckoutIdentity(secret,context,accepted));
  assert.deepEqual([saved.subtotalCents,saved.deliveryFeeCents,saved.taxCents,saved.totalCents,saved.depositCents,saved.remainingBalanceCents],
   [5000,delivery,415,total,deposit,balance]);
 });
}

test("furniture package minimum rejects $39.99 and accepts $40",async()=>{
 const context={businessId:tenant,destination:{city:"Gilbert",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true};
 const request={start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",
  selections:[{kind:"package",id:packageId,quantity:1}]};
 const rule={id:"rule",active:true,categories:["Tables"],minimum_rental_subtotal_cents:4000,
  delivery_fee_override_cents:null,zone_overrides:{"20":2500}};
 const below=tenantFixture({packagePriceCents:3999,singleComponent:true,deliveryRules:[rule]});
 await assert.rejects(below.quote(below.db,context,request),/minimum rental order/);
 const boundary=tenantFixture({packagePriceCents:4000,singleComponent:true,deliveryRules:[rule]});
 assert.equal((await boundary.quote(boundary.db,context,request)).rentalSubtotalCents,4000);
});
