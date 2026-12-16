import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";

// Exercise the actual submission handler with a controllable network response.
function fixture(){
 const source=readFileSync("components/PartyRentalBookingClient.tsx","utf8");
 const fn=source.slice(source.indexOf(" async function completeBooking("),source.indexOf(" function submit(data:FormData)"));
 const requests:any[]=[],errors:string[]=[],redirects:string[]=[];
 let resolve!:(value:any)=>void;
 const pending=new Promise(r=>{resolve=r;});
 const quote={expiresAt:Date.now()+60000,quoteToken:"signed",totalCents:9000,depositCents:4500,remainingBalanceCents:4500};
 const context:any={total:9000,HTMLInputElement:class {},updatedQuote:quote,automaticQuote:{quote,retry:()=>{context.retries++;}},retries:0,pricingKey:"key",pricingKeyRef:{current:"key"},
  checkoutInFlight:{current:false},checkoutQuoteEpoch:{current:0},ensureCurrent:()=>true,handoffPending:false,
  accessoryReady:true,hasUnresolvedAccessories:()=>false,staleAddonSelections:[],staleBannerSelections:[],
  themedBannerSelections:{},themedBanners:[],customerAddonQuantities:{},customerCatalogAddons:[],
  mixed:{hydrated:true,changing:false,packages:{}},packageCartActive:false,packageCheckoutAuthorization:()=>({allowed:true}),
  setupService:{},restrictedSetupSelection:false,packageCheckoutAmountsReady:true,deliveryStatus:"ready",
  promoPending:false,date:"2026-10-03",startTime:"09:00",endDate:"2026-10-03",endTime:"17:00",
  requestRentalPeriod:()=>({endDate:"2026-10-03",endTime:"17:00"}),selected:[{id:"rental"}],priced:()=>({}),
  trackBookingFunnel:()=>{},businessSlug:"tenant",flowSource:"date_first",setBookingError:(s:string)=>errors.push(s),
  setSubmitting:()=>{},setUpdatedQuote:()=>{},setCheckoutAgreementAccepted:()=>{},setConfirmedTotal:()=>{},setInvoiceLaterConfirmation:()=>{},
  checkoutRef:{current:null},customerAddonCheckoutRequestKey:{current:null},buildCheckoutPayload:(data:FormData)=>Object.fromEntries(data),
  bookingAttributionSession:()=>"session",bookingAttributionValues:()=>({utm_source:"offline"}),window:{location:{assign:(url:string)=>redirects.push(url)}},
  fetch:async(_url:string,options:any)=>{requests.push(JSON.parse(options.body));return pending;}};
 runInNewContext(ts.transpileModule(fn,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText,context);
 const data=new FormData();data.set("agreementAccepted","true");data.set("depositAccepted","true");data.set("finalPaymentAccepted","true");
 return {context,data,requests,errors,redirects,resolve,submit:()=>context.completeBooking(data)};
}

test("current quote and consent submit once to Stripe",async()=>{
 const f=fixture();const first=f.submit();await f.submit();
 assert.equal(f.requests.length,1);assert.equal(f.requests[0].quoteToken,"signed");
 assert.equal(f.requests[0].acceptedTotalCents,9000);assert.equal(f.requests[0].acceptedDepositCents,4500);
 assert.equal(f.requests[0].attributionSessionId,"session");
 f.resolve({ok:true,json:async()=>({url:"https://checkout.stripe.com/test"})});await first;
 assert.deepEqual(f.redirects,["https://checkout.stripe.com/test"]);
});
test("stale pricing and missing consent never submit",async()=>{
 const stale=fixture();stale.context.updatedQuote.expiresAt=0;await stale.submit();
 assert.equal(stale.requests.length,0);assert.equal(stale.context.retries,1);
 const missing=fixture();missing.data.delete("agreementAccepted");await missing.submit();
 assert.equal(missing.requests.length,0);assert.match(missing.errors[0],/accept the rental agreement/);
});
test("a changed server quote requires renewed consent and does not redirect",async()=>{
 const f=fixture();const pending=f.submit();
 f.resolve({ok:false,status:409,json:async()=>({code:"CHECKOUT_QUOTE_CHANGED",error:"Pricing changed"})});
 await pending;assert.equal(f.context.retries,1);assert.equal(f.redirects.length,0);assert.equal(f.context.checkoutInFlight.current,false);
});
test("a changed draft during submission cannot redirect on an obsolete response",async()=>{
 const f=fixture();const pending=f.submit();f.context.checkoutQuoteEpoch.current++;
 f.resolve({ok:true,json:async()=>({url:"https://checkout.stripe.com/test"})});await pending;
 assert.equal(f.redirects.length,0);
});
