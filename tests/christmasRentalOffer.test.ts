import test from "node:test";
import assert from "node:assert/strict";
import {COPPER_STATE_BOUNCE_BUSINESS_ID,christmasPricingDate,christmasRentalWindow,qualifiesForChristmasRentalOffer,rentalOfferPricingContext} from "../lib/thanksgivingRentalOffer.ts";
import {applyRentalDatePrice} from "../lib/rentalPricing.ts";
import {applyRentalOfferPrice} from "../lib/thanksgivingRentalOffer.ts";
import {calculateBookingTax} from "../lib/bookingTax.ts";

const inflatable={name:"Holiday Bounce House",category:"Inflatables"};

test("Christmas promotion preselects Dec 23–26 and keeps the Dec 25 price",()=>{
 assert.deepEqual(christmasRentalWindow(),{delivery:"2026-12-23",christmas:"2026-12-25",pickup:"2026-12-26"});
 assert.equal(christmasPricingDate(),"2026-12-25");
});

test("Christmas promotional pricing only applies to the corrected rental window",()=>{
 const input={offer:"christmas",businessId:COPPER_STATE_BOUNCE_BUSINESS_ID,rentalDate:"2026-12-23",rentalEndDate:"2026-12-26",item:inflatable};
 assert.equal(qualifiesForChristmasRentalOffer(input),true);
 assert.equal(qualifiesForChristmasRentalOffer({...input,rentalDate:"2026-12-24"}),false);
 assert.equal(qualifiesForChristmasRentalOffer({...input,rentalEndDate:"2026-12-25"}),false);
 assert.equal(qualifiesForChristmasRentalOffer({...input,offer:undefined}),false);
});

test("server promotion context keeps the Dec 23–26 reservation window but prices Dec 25 once",()=>{
 const context=rentalOfferPricingContext({offer:"christmas",businessId:COPPER_STATE_BOUNCE_BUSINESS_ID,rentalDate:"2026-12-23",rentalEndDate:"2026-12-26",item:inflatable});
 assert.deepEqual(context,{kind:"christmas",pricingDate:"2026-12-25",includedDays:4});
 // The deliberately distinct holiday price must be used once, not multiplied by four days.
 const price=applyRentalDatePrice({originalBasePriceCents:11000,dateAdjustedBasePriceCents:28750,appliedDateRuleId:"christmas",appliedDateRuleType:"specific_date",appliedDateRuleName:"Christmas",rentalDate:context!.pricingDate,version:1},4,{standardRentalHours:24,allowMultiDay:true,additionalDayPricingType:"percentage_discount",additionalDayDiscountPercent:100,additionalDayFlatRateCents:null,maxRentalDays:null});
 assert.equal(price.totalUnitPriceCents,28750);
 assert.equal(rentalOfferPricingContext({offer:"christmas",businessId:COPPER_STATE_BOUNCE_BUSINESS_ID,rentalDate:"2026-12-24",rentalEndDate:"2026-12-26",item:inflatable}),null);
});

test("Christmas extensions use the configured holiday base and existing rate rules across weekdays and weekends",()=>{
 const rules={standardRentalHours:24,allowMultiDay:true,additionalDayPricingType:"percentage_discount" as const,additionalDayDiscountPercent:25,additionalDayFlatRateCents:null,maxRentalDays:8};
 const windows=[[23,26,0],[23,27,1],[22,26,1],[22,27,2],[23,28,2],[21,28,4],[23,26,0]];
 for(const [start,end,extra] of windows){
  const offer=rentalOfferPricingContext({offer:"christmas",businessId:COPPER_STATE_BOUNCE_BUSINESS_ID,rentalDate:`2026-12-${start}`,rentalEndDate:`2026-12-${end}`,item:inflatable});
  const prices=[28000,36000].map(base=>applyRentalOfferPrice({originalBasePriceCents:11000,dateAdjustedBasePriceCents:base,appliedDateRuleId:"holiday",appliedDateRuleType:"specific_date",appliedDateRuleName:"Christmas",rentalDate:"2026-12-25",version:1},end-start+1,rules,offer));
  assert.equal(prices[0].christmasExtraDays,extra);
  assert.equal(prices[0].rentalDays,end-start+1);
  assert.equal(prices[0].totalUnitPriceCents,28000+extra*21000);
  assert.equal(prices[0].totalUnitPriceCents*2+prices[1].totalUnitPriceCents,92000+extra*69000);
 }
});

test("extended Christmas line quantities reconcile with the booking total and payment split",async()=>{
 const offer=rentalOfferPricingContext({offer:"christmas",businessId:COPPER_STATE_BOUNCE_BUSINESS_ID,rentalDate:"2026-12-22",rentalEndDate:"2026-12-27",item:inflatable});
 const holiday={originalBasePriceCents:11000,dateAdjustedBasePriceCents:28750,appliedDateRuleId:"holiday",appliedDateRuleType:"specific_date" as const,appliedDateRuleName:"Christmas",rentalDate:"2026-12-25",version:1};
 const flat={standardRentalHours:24,allowMultiDay:true,additionalDayPricingType:"flat_rate" as const,additionalDayDiscountPercent:0,additionalDayFlatRateCents:5500,maxRentalDays:7};
 const price=applyRentalOfferPrice(holiday,6,flat,offer);
 assert.equal(price.totalUnitPriceCents,39750);
 assert.throws(()=>applyRentalOfferPrice(holiday,6,{...flat,allowMultiDay:false},offer),/limited/);
 assert.throws(()=>applyRentalOfferPrice(holiday,6,{...flat,maxRentalDays:5},offer),/limited/);
 const quote=await calculateBookingTax({
  lines:[{id:"bounce",amountCents:price.totalUnitPriceCents*2,taxable:true}],
  discountCents:0,delivery:{id:"delivery",amountCents:2500,taxable:false},depositPercent:25,exempt:false,
  settings:{taxEnabled:false,calculationMethod:"manual",displayMode:"exclusive",manualTaxRateBasisPoints:0,defaultInvoiceItemTaxable:true},
 },async()=>{throw new Error("Automatic tax was not expected");});
 assert.equal(quote.subtotalCents,79500);
 assert.equal(quote.totalCents,82000);
 assert.equal(quote.depositCents,20500);
 assert.equal(quote.remainingBalanceCents,61500);
});
