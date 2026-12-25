import assert from "node:assert/strict";
import test from "node:test";
import {classifyRentalDelivery,evaluateRentalDeliveryRule,rentalDeliveryRuleFromRows} from "../lib/rentalDeliveryRules.ts";

const rule={id:"r",active:true,categories:["Furniture"],minimumRentalSubtotalCents:7500,zoneOverrides:{"25":4000},deliveryFeeOverrideCents:null};
test("furniture-only minimum excludes tax and delivery",()=>{const classification=classifyRentalDelivery([{kind:"rental",category:"Furniture",quantity:1}]);assert.equal(evaluateRentalDeliveryRule(rule,{classification,rentalSubtotalCents:7499,pickup:false,zone:"Gilbert"}).eligible,false);assert.equal(evaluateRentalDeliveryRule(rule,{classification,rentalSubtotalCents:7500,pickup:false,zone:"Gilbert"}).eligible,true);});
test("furniture acceptance boundaries ignore a nonzero delivery fee",()=>{const classification=classifyRentalDelivery([{kind:"rental",category:"Furniture",quantity:1}]);for(const [subtotal,eligible] of [[4500,false],[6000,false],[7500,true],[9000,true]] as const)assert.equal(evaluateRentalDeliveryRule(rule,{classification,rentalSubtotalCents:subtotal,pickup:false,zone:"Mesa"}).eligible,eligible);});
test("configured zone override remains explicit",()=>{const furniture=classifyRentalDelivery([{kind:"rental",category:"Furniture",quantity:1}]);assert.equal(evaluateRentalDeliveryRule(rule,{classification:furniture,rentalSubtotalCents:7500,pickup:false,zone:"25"}).feeCents,4000);});
test("unlisted cities and configured categories preserve inherited pricing",()=>{const furniture=classifyRentalDelivery([{kind:"rental",category:"Furniture",quantity:1}]);assert.equal(evaluateRentalDeliveryRule(rule,{classification:furniture,rentalSubtotalCents:7500,pickup:false,zone:"Mesa"}).feeCents,null);const other=classifyRentalDelivery([{kind:"rental",category:"Concession",quantity:1}]);assert.equal(evaluateRentalDeliveryRule(rule,{classification:other,rentalSubtotalCents:1,pickup:false,zone:"Gilbert"}).eligible,true);});
test("ambiguous active rules fail closed",()=>{const row={id:"r",active:true,categories:[],minimum_rental_subtotal_cents:7500,delivery_fee_override_cents:null};assert.throws(()=>rentalDeliveryRuleFromRows([row,{...row,id:"duplicate"}]),/Multiple active rental delivery rules/);});
test("Copper State Bounce furniture minimum accepts $50 and requires $10 more at $30",()=>{
 const active={id:"current",active:true,categories:["Tables & Chairs"],minimum_rental_subtotal_cents:4000,delivery_fee_override_cents:null,zone_overrides:{"20":null,"30":null}};
 const selected=rentalDeliveryRuleFromRows([active,{...active,id:"old",active:false,minimum_rental_subtotal_cents:7500}]);
 const classification=classifyRentalDelivery([{kind:"rental",category:"Tables & Chairs",quantity:2}]);
 assert.equal(evaluateRentalDeliveryRule(selected,{classification,rentalSubtotalCents:5000,pickup:false,zone:"Gilbert"}).eligible,true);
 const below=evaluateRentalDeliveryRule(selected,{classification,rentalSubtotalCents:3000,pickup:false,zone:"Gilbert"});
 assert.equal(below.eligible,false);
 assert.match(below.message??"",/40\.00/);
 assert.equal(selected!.minimumRentalSubtotalCents-3000,1000);
 assert.equal(evaluateRentalDeliveryRule(selected,{classification,rentalSubtotalCents:5000,pickup:false,zone:"Gilbert"}).feeCents,null);
});
