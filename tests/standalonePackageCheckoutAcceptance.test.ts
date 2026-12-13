import test from "node:test";
import assert from "node:assert/strict";
import {tenantFixture} from "./mixedCheckoutTenantFixture.test.ts";
import {issueMixedCheckoutIdentity,acceptServerMixedCheckout} from "../lib/mixedCheckoutIdentity.ts";
import {rentalSetupInvoiceLines} from "../lib/rentalSetupService.ts";

const tenant="00000000-0000-4000-8000-000000000001";
const packageId="00000000-0000-4000-8000-000000000002";
const table="00000000-0000-4000-8000-000000000003";
const chair="00000000-0000-4000-8000-000000000004";

test("standalone package quote, signed acceptance and booking RPC preserve setup finance",async()=>{
 const fixture=tenantFixture();
 let acceptedRequest:Record<string,unknown>|undefined;
 (fixture.db as any).rpc=async(name:string,params:Record<string,unknown>)=>{
  assert.equal(name,"accept_mixed_checkout_quote");
  acceptedRequest=params;
  return {data:{status:"pending_payment",booking_id:"booking-fixture"},error:null};
 };
 const context={businessId:tenant,verifiedCheckoutSessionId:"00000000-0000-4000-8000-000000000099",expiresAt:Date.now()+60_000};
 const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},
  {start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",setupSelected:true,setupProductIds:[table,chair],selections:[{kind:"package",id:packageId,quantity:1}]});
 assert.equal(quote.totalCents,11400);
 assert.equal(quote.depositCents,4500);
 assert.equal(quote.remainingBalanceCents,6900);
 assert.equal(quote.lines[0].revision,"rev-seating-24");
 assert.deepEqual(quote.equipment,[{inventoryItemId:table,quantity:4},{inventoryItemId:chair,quantity:24}]);
 const accepted={window:{rentalDate:"2031-07-11",email:"fixture@example.test",address:"123 Main",city:"Mesa",zipCode:"85201"},quote,account:"acct_fixture"};
 const token=issueMixedCheckoutIdentity("fixture-secret-at-least-thirty-two-bytes",context,accepted);
 const result=await acceptServerMixedCheckout(fixture.db,"fixture-secret-at-least-thirty-two-bytes",context,accepted,token);
 assert.deepEqual(result,{bookingId:"booking-fixture",status:"pending_payment"});
 const persisted=acceptedRequest?.p_quote as any;
 assert.equal(persisted.totalCents,11400);
 assert.equal(persisted.depositCents,4500);
 assert.equal(persisted.remainingBalanceCents,6900);
 assert.equal(persisted.setupService.feeCents,2400);
 assert.deepEqual(persisted.setupService.selectedProducts.map((row:any)=>[row.inventoryItemId,row.quantity,row.unitRateCents]),[[table,4,300],[chair,24,50]]);
 assert.equal(persisted.lines[0].revision,"rev-seating-24");
 const invoice=rentalSetupInvoiceLines([{id:"visit",name_snapshot:"Rental",description_snapshot:null,quantity:1,unit_type_snapshot:"visit",unit_price_cents:11400,line_total_cents:11400}],{
  grand_total_cents:11400,subtotal_cents:11400,tax_total_cents:0,
 },{total_cents:11400,tax_snapshot:{setupService:persisted.setupService}});
 assert.equal(invoice.reduce((sum,line)=>sum+line.line_total_cents,0),11400);
 assert.equal(invoice.length,3);
});
