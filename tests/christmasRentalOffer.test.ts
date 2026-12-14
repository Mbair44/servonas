import test from "node:test";
import assert from "node:assert/strict";
import {CHRISTMAS_MESSAGE,COPPER_STATE_BOUNCE_BUSINESS_ID,assertPublicRentalPeriod,christmasBookingOpen,christmasPricingDate,christmasRentalWindow,qualifiesForChristmasRentalOffer,rentalOfferPricingContext,applyRentalOfferPrice} from "../lib/thanksgivingRentalOffer.ts";
import {calculateBookingTax} from "../lib/bookingTax.ts";

const inflatable={name:"White Castle",category:"Inflatables"};
const bookingDate=new Date("2026-12-14T18:00:00Z");
const window={offer:"christmas",businessId:COPPER_STATE_BOUNCE_BUSINESS_ID,rentalDate:"2026-12-23",rentalEndDate:"2026-12-26",item:inflatable,now:bookingDate};
const rules={standardRentalHours:24,allowMultiDay:false,additionalDayPricingType:"full_price" as const,additionalDayDiscountPercent:0,additionalDayFlatRateCents:null,maxRentalDays:1};
const datePrice={originalBasePriceCents:18500,dateAdjustedBasePriceCents:18500,appliedDateRuleId:null,appliedDateRuleType:null,appliedDateRuleName:null,rentalDate:"2026-12-23",version:1};

test("Christmas uses December 23 pricing and the fixed December 23–26 occupied window",()=>{
 assert.deepEqual(christmasRentalWindow(),{delivery:"2026-12-23",christmas:"2026-12-25",pickup:"2026-12-26"});
 assert.equal(christmasPricingDate(),"2026-12-23");
 assert.equal(CHRISTMAS_MESSAGE,"Delivered Wednesday, Dec 23 · Picked up Saturday, Dec 26 · One-day price");
 const context=rentalOfferPricingContext(window);
 assert.deepEqual(context,{kind:"christmas",pricingDate:"2026-12-23",includedDays:4});
 const price=applyRentalOfferPrice(datePrice,4,rules,context);
 assert.equal(price.totalUnitPriceCents,18500);
 assert.equal(price.rentalDays,4);
 assert.equal(price.christmasExtraDays,0);
});

test("Christmas date, tenant, product, and expiry restrictions reject manipulation",()=>{
 assert.equal(qualifiesForChristmasRentalOffer(window),true);
 for(const change of [{rentalDate:"2026-12-24"},{rentalDate:"2026-12-22"},{rentalEndDate:"2026-12-25"},{rentalEndDate:"2026-12-27"},{businessId:"00000000-0000-0000-0000-000000000000"},{item:{name:"Chair",category:"Furniture"}},{offer:undefined},{now:new Date("2026-12-23T08:00:00Z")}]){
  assert.equal(qualifiesForChristmasRentalOffer({...window,...change}),false);
 }
 assert.equal(christmasBookingOpen(COPPER_STATE_BOUNCE_BUSINESS_ID,bookingDate),true);
 assert.equal(christmasBookingOpen(COPPER_STATE_BOUNCE_BUSINESS_ID,new Date("2026-12-23T08:00:00Z")),false);
});

test("public rentals are single day unless the exact authorized promotion applies",()=>{
 assert.doesNotThrow(()=>assertPublicRentalPeriod({businessId:COPPER_STATE_BOUNCE_BUSINESS_ID,rentalDate:"2026-12-23",rentalEndDate:"2026-12-23",item:inflatable}));
 assert.throws(()=>assertPublicRentalPeriod({businessId:COPPER_STATE_BOUNCE_BUSINESS_ID,rentalDate:"2026-12-23",rentalEndDate:"2026-12-24",item:inflatable}),/one rental day/);
 assert.throws(()=>assertPublicRentalPeriod({...window,rentalEndDate:"2026-12-27"}),/unavailable/);
});

test("White Castle $185 rental produces a $92.50 deposit without altering tax or delivery",async()=>{
 const price=applyRentalOfferPrice(datePrice,4,rules,rentalOfferPricingContext(window));
 const quote=await calculateBookingTax({lines:[{id:"white-castle",amountCents:price.totalUnitPriceCents,taxable:false}],discountCents:0,delivery:{id:"gilbert-delivery",amountCents:0,taxable:false},depositPercent:50,exempt:false,settings:{taxEnabled:false,calculationMethod:"manual",displayMode:"exclusive",manualTaxRateBasisPoints:0,defaultInvoiceItemTaxable:true}},async()=>{throw Error("Automatic tax was not expected");});
 assert.equal(quote.subtotalCents,18500);
 assert.equal(quote.totalCents,18500);
 assert.equal(quote.depositCents,9250);
 assert.equal(quote.remainingBalanceCents,9250);
});
