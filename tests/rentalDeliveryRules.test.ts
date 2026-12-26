import assert from "node:assert/strict";
import test from "node:test";
import {classifyRentalDelivery,evaluateRentalDeliveryRule,furnitureMileageOverride,rentalDeliveryRuleFromRows} from "../lib/rentalDeliveryRules.ts";

const rule={id:"r",active:true,categories:["Furniture"],minimumRentalSubtotalCents:7500,zoneOverrides:{"25":4000},deliveryFeeOverrideCents:null};
test("furniture-only minimum excludes tax and delivery",()=>{const classification=classifyRentalDelivery([{kind:"rental",category:"Furniture",quantity:1}]);assert.equal(evaluateRentalDeliveryRule(rule,{classification,rentalSubtotalCents:7499,pickup:false,zone:"Gilbert"}).eligible,false);assert.equal(evaluateRentalDeliveryRule(rule,{classification,rentalSubtotalCents:7500,pickup:false,zone:"Gilbert"}).eligible,true);});
test("furniture acceptance boundaries ignore a nonzero delivery fee",()=>{const classification=classifyRentalDelivery([{kind:"rental",category:"Furniture",quantity:1}]);for(const [subtotal,eligible] of [[4500,false],[6000,false],[7500,true],[9000,true]] as const)assert.equal(evaluateRentalDeliveryRule(rule,{classification,rentalSubtotalCents:subtotal,pickup:false,zone:"Mesa"}).eligible,eligible);});
test("configured zone override remains explicit",()=>{const furniture=classifyRentalDelivery([{kind:"rental",category:"Furniture",quantity:1}]);assert.equal(evaluateRentalDeliveryRule(rule,{classification:furniture,rentalSubtotalCents:7500,pickup:false,zone:"25"}).feeCents,4000);});
test("unlisted cities and configured categories preserve inherited pricing",()=>{const furniture=classifyRentalDelivery([{kind:"rental",category:"Furniture",quantity:1}]);assert.equal(evaluateRentalDeliveryRule(rule,{classification:furniture,rentalSubtotalCents:7500,pickup:false,zone:"Mesa"}).feeCents,null);const other=classifyRentalDelivery([{kind:"rental",category:"Concession",quantity:1}]);assert.equal(evaluateRentalDeliveryRule(rule,{classification:other,rentalSubtotalCents:1,pickup:false,zone:"Gilbert"}).eligible,true);});
test("ambiguous active rules fail closed",()=>{const row={id:"r",active:true,categories:[],minimum_rental_subtotal_cents:7500,delivery_fee_override_cents:null};assert.throws(()=>rentalDeliveryRuleFromRows([row,{...row,id:"duplicate"}]),/Multiple active rental delivery rules/);});

test("manual furniture orders use the verified mileage tier even when the base fee is free",()=>{
 const classification=classifyRentalDelivery([{kind:"rental",category:"Tables & Chairs",quantity:1},{kind:"rental",category:"Tables & Chairs",quantity:6}]);
 const furnitureRule={id:"f",active:true,categories:["Tables & Chairs"],minimumRentalSubtotalCents:4000,deliveryFeeOverrideCents:0,zoneOverrides:{"20":2500,"30":5000,"40":10000}};
 assert.equal(classification.kind,"furniture_only");
 assert.equal(furnitureMileageOverride(furnitureRule,{classification,city:"Mesa",distanceMiles:20}),2500);
 assert.equal(furnitureMileageOverride(furnitureRule,{classification,city:"Mesa",distanceMiles:20.1}),5000);
 assert.equal(furnitureMileageOverride({...furnitureRule,cityOverrides:{mesa:3500}},{classification,city:" Mesa ",distanceMiles:20}),3500);
 assert.equal(furnitureMileageOverride({...furnitureRule,zoneOverrides:{"20":null}},{classification,city:"Mesa",distanceMiles:10}),null);
 assert.equal(evaluateRentalDeliveryRule(furnitureRule,{classification,rentalSubtotalCents:3999,pickup:false}).eligible,false);
});

test("staff minimum override permits a below-minimum furniture quote and retains delivery pricing",()=>{
 const classification=classifyRentalDelivery([{kind:"rental",category:"Tables & Chairs",quantity:7}]);
 const configured={...rule,minimumRentalSubtotalCents:4000,cityOverrides:{mesa:5000}};
 assert.equal(evaluateRentalDeliveryRule(configured,{classification,rentalSubtotalCents:2500,pickup:false}).eligible,false);
 const result=evaluateRentalDeliveryRule(configured,{classification,rentalSubtotalCents:2500,pickup:false,overrideFurnitureMinimum:true});
 assert.equal(result.eligible,true);
 assert.equal(furnitureMileageOverride(configured,{classification,city:"Mesa",distanceMiles:12}),5000);
 assert.equal(evaluateRentalDeliveryRule(configured,{classification,rentalSubtotalCents:2500,pickup:true,overrideFurnitureMinimum:true}).eligible,false);
});
