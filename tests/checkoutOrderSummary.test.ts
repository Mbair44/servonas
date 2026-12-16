import assert from "node:assert/strict";
import {test} from "node:test";
import {checkoutOrderSummary,rentalOrderSummaryLines} from "../lib/checkoutOrderSummary";

test("rental summary separates additional days and selected charges without changing the price",()=>{
 const lines=rentalOrderSummaryLines({id:"table",name:"Table",quantity:2,baseUnitCents:1000,additionalDaysCents:800,
  optionsCents:200,operatorCents:500,totalCents:3500});
 assert.deepEqual(lines.map(line=>[line.kind,line.amountCents]),[["rental",2000],["additional_days",800],["option",200],["operator",500]]);
 assert.equal(checkoutOrderSummary(lines,3500,"SAVE",{kind:"full_payment"}).promoCode,"SAVE");
 assert.throws(()=>checkoutOrderSummary(lines,3499,null,{kind:"invoice_later"}));
 assert.throws(()=>rentalOrderSummaryLines({id:"x",name:"X",quantity:1,baseUnitCents:100,additionalDaysCents:0,totalCents:101}));
});

test("package, generator and accessories remain distinct and reconcile",()=>{
 const lines=[
  {id:"package:p",kind:"package" as const,name:"Party package",quantity:1,amountCents:10000},
  {id:"addon:g",kind:"generator" as const,name:"Generator",quantity:2,amountCents:6000},
  {id:"addon:a",kind:"accessory" as const,name:"Table covers",quantity:3,amountCents:1500},
  {id:"banner:b",kind:"banner" as const,name:"Holiday banner",quantity:1,amountCents:1200},
  {id:"setup",kind:"setup" as const,name:"Setup",quantity:1,amountCents:2000}
 ];
 assert.deepEqual(checkoutOrderSummary(lines,20700,null,{kind:"percentage_deposit",percent:25}).lines,lines);
});
