import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {requirePublicAmounts} from '../lib/publicBookingNumbers.ts';
import {packageCheckoutAuthorization} from '../lib/mixedCheckoutGate.ts';
import {cartSelections} from '../lib/mixedRentalCart.ts';
import {packageQuoteSetupFields} from '../lib/packageCheckoutDisplay.ts';
import {checkoutPriceReviewNotice} from '../lib/checkoutPriceReview.ts';
import {createElement} from 'react';
import {CheckoutPriceSummary} from '../components/CheckoutPriceSummary.tsx';
import * as React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

(globalThis as unknown as {React:typeof React}).React=React;

function fixture(){
 const source=readFileSync('components/PartyRentalBookingClient.tsx','utf8');
 const fn=source.split('\n').find(line=>line.includes('async function completeBooking('))!;
 const requests:any[]=[],errors:string[]=[],redirects:string[]=[];
 let resolve!:(value:any)=>void;
 const pending=new Promise(r=>{resolve=r;});
 // completeBooking now reads the tenant setup/checkout gate before both individual and package checkout. Keep the extracted VM fixture faithful to that production dependency.
 const context:any={checkoutInFlight:{current:false},checkoutQuoteEpoch:{current:0},mixed:{hydrated:true,changing:false,packages:{}},packageCartActive:false,packageSetupRestricted:false,restrictedSetupSelection:false,PACKAGE_SETUP_UNAVAILABLE_MESSAGE:"Setup and teardown services for this package are temporarily unavailable online. Please contact us for assistance.",packageQuoteRequest:false,packageQuoteReady:true,packageCheckoutAmountsReady:true,updatedQuote:null,previousAuthoritativeQuoteRef:{current:null},checkoutPriceReviewNotice,cartSelections,packageCheckoutAuthorization,setupService:{enabled:false,mixedCheckoutEnabled:false,standalonePackageCheckoutEnabled:false,perProductSelectionEnabled:false},setupQuote:{},setupItems:'',setupSelected:false,selectedSetupProductIds:[],promoPending:false,date:'2026-10-03',startTime:'09:00',endDate:'2026-10-03',endTime:'17:00',requestRentalPeriod:()=>({endDate:'2026-10-03',endTime:'17:00'}),selected:[{id:'rental'}],priced:()=>({}),trackBookingFunnel:()=>{},businessSlug:'tenant',flowSource:'date_first',setBookingError:(s:string)=>errors.push(s),setSubmitting:()=>{},total:23500,deposit:11750,remainingBalance:11750,subtotal:23500,deliveryFee:0,deliveryTax:0,activeSetupFee:0,packageSetupEstimate:0,calculatedTotal:23500,onlinePaymentsReady:true,cancellationPolicy:null,weatherPolicy:'weather',waiverPolicy:'waiver',appliedPromo:null,holidayOffer:null,customerAddonQuantities:{},customerAddonCheckoutRequestKey:{current:null},attributionSessionId:'session',bookingAttributionSession:()=>'qr-session',bookingAttributionValues:()=>({utm_source:'offline',utm_medium:'qr',utm_campaign:'sandwich_sign'}),quantities:{rental:1},operatorFor:()=>false,optionSelections:{},setUpdatedQuote:(q:any)=>{context.quote=q;},setConfirmedTotal:()=>{},setInvoiceLaterConfirmation:()=>{},window:{location:{assign:(url:string)=>redirects.push(url)}},fetch:async(_url:string,options:any)=>{requests.push(JSON.parse(options.body));return pending;}};
 context.deliveryStatus='ready';context.requirePublicAmounts=requirePublicAmounts;context.packageQuoteSetupFields=packageQuoteSetupFields;
 runInNewContext(ts.transpileModule(fn,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText,context);
 const data=new FormData();data.set('agreementAccepted','true');data.set('depositAccepted','true');data.set('finalPaymentAccepted','true');
 return {context,data,requests,errors,redirects,resolve,submit:()=>context.completeBooking(data)};
}
test('accepted terms go directly to Stripe and rapid duplicate submission is ignored',async()=>{
 const f=fixture();const first=f.submit();await f.submit();assert.equal(f.requests.length,1);
 assert.equal(f.requests[0].acceptedTotalCents,23500);assert.equal(f.requests[0].acceptedDepositCents,11750);
 assert.equal(f.requests[0].attributionSessionId,'qr-session');assert.deepEqual(f.requests[0].attribution,{utm_source:'offline',utm_medium:'qr',utm_campaign:'sandwich_sign'});
 assert.equal(f.requests[0].depositAccepted,'true');assert.equal(f.requests[0].finalPaymentAccepted,'true');
 f.resolve({ok:true,json:async()=>({url:'https://checkout.stripe.com/test'})});await first;
 assert.deepEqual(f.redirects,['https://checkout.stripe.com/test']);assert.equal(f.context.checkoutInFlight.current,true);
});
test('missing agreement never starts checkout',async()=>{const f=fixture();f.data.delete('agreementAccepted');await f.submit();assert.equal(f.requests.length,0);assert.match(f.errors[0],/accept the rental agreement/);});
test('changed server price is displayed without automatic retry or redirect',async()=>{
 const f=fixture();const first=f.submit();f.resolve({ok:true,json:async()=>({requiresPriceReview:true,subtotalCents:18500,discountCents:5000,deliveryFeeCents:10000,taxCents:1080,totalCents:24580,depositCents:12290,remainingBalanceCents:12290})});await first;
 assert.equal(f.context.quote.totalCents,24580);assert.equal(f.requests.length,1);assert.equal(f.redirects.length,0);assert.equal(f.context.checkoutInFlight.current,false);assert.match(f.errors.at(-1)!,/final price has changed/);
});
test('a refreshed quote warns when subtotal and discount change even if total is unchanged',async()=>{
 const f=fixture();
 f.context.previousAuthoritativeQuoteRef.current={subtotalCents:9000,discountCents:0,deliveryFeeCents:0,taxCents:0,totalCents:9000,depositCents:4500,remainingBalanceCents:4500,setupFeeCents:0};
 const pending=f.submit();
 f.resolve({ok:true,json:async()=>({requiresPriceReview:true,subtotalCents:10000,discountCents:1000,deliveryFeeCents:0,taxCents:0,totalCents:9000,depositCents:4500,remainingBalanceCents:4500,setupFeeCents:0})});
 await pending;
 const rendered=renderToStaticMarkup(createElement('div',{role:'alert'},f.errors.at(-1)));
 assert.match(rendered,/final price has changed/);
 assert.equal(f.redirects.length,0);
});
test('standalone package can request its authoritative quote without a preview deposit',async()=>{
 const f=fixture();
 Object.assign(f.context,{packageCartActive:true,packageQuoteRequest:true,packageQuoteReady:true,packageCheckoutAmountsReady:true,deposit:Number.NaN,selectedSetupProductIds:['table-id','chair-id'],
  selected:[],quantities:{},mixed:{hydrated:true,changing:false,packages:{'package-id':1},quote:{rentalSubtotalCents:9000,addonSubtotalCents:0,discountCents:0}},
  setupService:{enabled:true,mixedCheckoutEnabled:false,standalonePackageCheckoutEnabled:true,perProductSelectionEnabled:true}});
 const first=f.submit();
 assert.equal(f.requests.length,1);
 assert.equal(Object.hasOwn(f.requests[0],'acceptedTotalCents'),false);
 assert.equal(Object.hasOwn(f.requests[0],'acceptedDepositCents'),false);
 assert.deepEqual(f.requests[0].setupProductIds,['table-id','chair-id']);
 assert.equal(f.requests[0].setupSelected,true);
 assert.deepEqual(f.requests[0].selections,[{kind:'package',id:'package-id',quantity:1}]);
 f.resolve({ok:true,json:async()=>({requiresPriceReview:true,subtotalCents:9000,discountCents:0,deliveryFeeCents:0,taxCents:0,totalCents:9000,depositCents:4500,remainingBalanceCents:4500})});
 await first;
 assert.equal(f.context.quote.depositCents,4500);
 assert.equal(f.redirects.length,0);
 const rendered=renderToStaticMarkup(createElement('div',{role:'alert'},f.errors.at(-1)));
 assert.match(rendered,/Final pricing is ready/);
 assert.doesNotMatch(rendered,/final price has changed|submit again/i);
});

for(const [name,totalCents] of [['Seating for 24',9000],['Birthday Package',22000]] as const){
 test(`unchanged ${name} authoritative quote renders final pricing without a false price-change warning`,async()=>{
  const f=fixture();
  Object.assign(f.context,{packageCartActive:true,packageQuoteRequest:true,packageCheckoutAmountsReady:true,total:totalCents,calculatedTotal:totalCents,deposit:Number.NaN,remainingBalance:Number.NaN,selected:[],quantities:{},mixed:{hydrated:true,changing:false,packages:{'package-id':1},quote:{rentalSubtotalCents:totalCents,addonSubtotalCents:0,discountCents:0}} ,setupService:{enabled:false,mixedCheckoutEnabled:false,standalonePackageCheckoutEnabled:true,perProductSelectionEnabled:false}});
  const pending=f.submit();
  assert.equal(f.requests.length,1);
  assert.equal(Object.hasOwn(f.requests[0],'acceptedTotalCents'),false);
  f.resolve({ok:true,json:async()=>({requiresPriceReview:true,subtotalCents:totalCents,discountCents:0,deliveryFeeCents:0,taxCents:0,totalCents,depositCents:totalCents/2,remainingBalanceCents:totalCents/2,setupFeeCents:0})});
  await pending;
  const rendered=renderToStaticMarkup(createElement('div',{role:'alert'},f.errors.at(-1)));
  assert.match(rendered,/Final pricing is ready/);
  assert.doesNotMatch(rendered,/final price has changed|submit again/i);
  assert.equal(f.redirects.length,0);
 });
}

test('Phoenix delivery review displays the reconciled total and sends the matching accepted amounts',async()=>{
 const f=fixture();Object.assign(f.context,{total:19000,deposit:9500,remainingBalance:9500,deliveryFee:10000,deliveryStatus:'ready',updatedQuote:null});
 const rendered=renderToStaticMarkup(createElement(CheckoutPriceSummary,{quotePending:false,onlinePaymentsReady:true,totalCents:19000,depositCents:9500,remainingBalanceCents:9500,hasSelectedCustomerAddons:false,customerAddonQuoted:false}));
 assert.match(rendered,/\$190\.00/);assert.match(rendered,/\$95\.00/);
 const pending=f.submit();assert.equal(f.requests[0].acceptedTotalCents,19000);assert.equal(f.requests[0].acceptedDepositCents,9500);
 f.resolve({ok:true,json:async()=>({requiresPriceReview:true,subtotalCents:9000,discountCents:0,deliveryFeeCents:10000,taxCents:0,totalCents:19000,depositCents:9500,remainingBalanceCents:9500})});await pending;
 assert.equal(f.context.quote.totalCents,19000);assert.equal(f.redirects.length,0);
});

test('an address edit while a quote is in flight discards that stale response',async()=>{
 const f=fixture();const pending=f.submit();f.context.checkoutQuoteEpoch.current++;
 f.resolve({ok:true,json:async()=>({requiresPriceReview:true,subtotalCents:9000,discountCents:0,deliveryFeeCents:0,taxCents:0,totalCents:9000,depositCents:4500,remainingBalanceCents:4500})});await pending;
 assert.equal(f.context.quote,undefined);assert.equal(f.redirects.length,0);assert.match(f.errors.at(-1)!,/delivery address or booking details changed/);
});
