import test from "node:test";
import assert from "node:assert/strict";
import {COPPER_STATE_BOUNCE_BUSINESS_ID,christmasPricingDate,christmasRentalWindow,qualifiesForChristmasRentalOffer} from "../lib/thanksgivingRentalOffer.ts";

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
});
