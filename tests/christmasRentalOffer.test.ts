import test from "node:test";
import assert from "node:assert/strict";
import {COPPER_STATE_BOUNCE_BUSINESS_ID,christmasPricingDate,christmasRentalWindow,qualifiesForChristmasRentalOffer,rentalOfferPricingContext} from "../lib/thanksgivingRentalOffer.ts";
import {applyRentalDatePrice} from "../lib/rentalPricing.ts";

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
 assert.deepEqual(context,{kind:"christmas",pricingDate:"2026-12-25"});
 // The deliberately distinct holiday price must be used once, not multiplied by four days.
 const price=applyRentalDatePrice({originalBasePriceCents:11000,dateAdjustedBasePriceCents:28750,appliedDateRuleId:"christmas",appliedDateRuleType:"specific_date",appliedDateRuleName:"Christmas",rentalDate:context!.pricingDate,version:1},4,{standardRentalHours:24,allowMultiDay:true,additionalDayPricingType:"percentage_discount",additionalDayDiscountPercent:100,additionalDayFlatRateCents:null,maxRentalDays:null});
 assert.equal(price.totalUnitPriceCents,28750);
 assert.equal(rentalOfferPricingContext({offer:"christmas",businessId:COPPER_STATE_BOUNCE_BUSINESS_ID,rentalDate:"2026-12-24",rentalEndDate:"2026-12-26",item:inflatable}),null);
});
