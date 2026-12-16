import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import * as React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {MixedRentalCartSummary} from "../components/MixedRentalCartSummary";
import {CheckoutPriceSummary} from "../components/CheckoutPriceSummary";
import {CheckoutSetupCharge,CheckoutDepositBasis} from "../components/CheckoutSetupBreakdown";
import {packageCheckoutDisplayTotal,packageQuoteSetupFields,readSetupSelection} from "../lib/packageCheckoutDisplay";
import {reconcileSetupProductIds,reconcileRestrictedSetupSelection,setupSelectionReadyToReconcile} from "../lib/setupSelectionFreshness";

(globalThis as unknown as {React:typeof React}).React=React;

const packageId="10000000-0000-4000-8000-000000000001";
const tableId="20000000-0000-4000-8000-000000000001";
const chairId="20000000-0000-4000-8000-000000000002";
const packageDef={id:packageId,name:"Seating for 24",priceCents:9000,components:[]} as any;
const selections=[{kind:"package" as const,id:packageId,quantity:1}];

for(const scenario of [{setup:1500,total:10500,label:"tables or chairs"},{setup:2400,total:11400,label:"both setups"}]){
 test(`both rendered checkout summaries include setup once for ${scenario.label}`,()=>{
  const quote:any={lines:[{kind:"package",id:packageId,quantity:1,name:"Seating for 24",unitPriceCents:9000,subtotalCents:9000}],rentalSubtotalCents:9000,addonSubtotalCents:0,discountCents:0,totalCents:9000,available:true,issues:[],eligibleAddons:[],equipment:[{inventoryItemId:tableId,quantity:10},{inventoryItemId:chairId,quantity:60}]};
  const top=renderToStaticMarkup(createElement(MixedRentalCartSummary,{selections,packages:[packageDef],quote,error:"",loading:false,changing:false,onQuantity:()=>{},names:{},setupFeeCents:scenario.setup}));
  const lowerTotal=packageCheckoutDisplayTotal({displayedTotalCents:quote.totalCents+scenario.setup,packageCartActive:true,authoritativeQuoteReady:false,customerAddonEstimateCents:0});
  const lower=renderToStaticMarkup(createElement(CheckoutPriceSummary,{quotePending:true,onlinePaymentsReady:true,totalCents:lowerTotal,depositCents:NaN,remainingBalanceCents:NaN,hasSelectedCustomerAddons:false,customerAddonQuoted:false}));
  const expected=scenario.total===10500?"$105.00":"$114.00";
  assert.ok(top.includes(`Estimated cart total before fees and taxes</span><strong>${expected}</strong>`));
  assert.ok(lower.includes(`Total <strong>${expected}</strong>`));
  assert.doesNotMatch(lower,scenario.total===10500?/\$120\.00/:/\$138\.00/);
 });
}

test("setup choices survive pending quotes and unrelated equipment removal, then prune when selected equipment leaves",()=>{
 const selected=[tableId,chairId];
 assert.deepEqual(readSetupSelection(JSON.stringify(selected)),selected);
 assert.deepEqual(reconcileSetupProductIds(selected,[],false),selected);
 assert.deepEqual(reconcileSetupProductIds(selected,[tableId,chairId],true),selected);
 assert.deepEqual(reconcileSetupProductIds(selected,[],true),[]);
});

test("restored package-only furniture clears stale setup after cart hydration",()=>{
 const selected=[tableId];
 const readiness={selectionHydrated:true,cartHydrated:true,packagesHydrated:false,packageCartActive:false,packageQuoteReady:false,packageSetupRestricted:false};
 assert.equal(setupSelectionReadyToReconcile(readiness),false);
 assert.equal(setupSelectionReadyToReconcile({...readiness,packagesHydrated:true,packageCartActive:true}),false);
 assert.equal(setupSelectionReadyToReconcile({...readiness,packagesHydrated:true,packageCartActive:true,packageSetupRestricted:true}),true);
 assert.deepEqual(reconcileRestrictedSetupSelection({selectedProductIds:selected,setupSelected:true,currentEquipmentIds:[],packageSetupRestricted:true}),{productIds:[],setupSelected:false});
 assert.deepEqual(reconcileRestrictedSetupSelection({selectedProductIds:[tableId,chairId],setupSelected:true,currentEquipmentIds:[tableId],packageSetupRestricted:true}),{productIds:[tableId],setupSelected:true});
 assert.deepEqual(reconcileRestrictedSetupSelection({selectedProductIds:selected,setupSelected:true,currentEquipmentIds:[tableId],packageSetupRestricted:false}),{productIds:selected,setupSelected:true});
 assert.equal(setupSelectionReadyToReconcile({...readiness,packagesHydrated:true,packageCartActive:true,packageQuoteReady:true}),true);
 assert.deepEqual(reconcileSetupProductIds(selected,[tableId,chairId]),selected);
 assert.deepEqual(reconcileSetupProductIds(selected,[chairId]),[]);
});

test("rendered checkout itemizes setup, explains deposit basis, and removes stale setup copy",()=>{
 const quote:any={lines:[{kind:"package",id:packageId,quantity:1,name:"Seating for 24",unitPriceCents:9000,subtotalCents:9000}],rentalSubtotalCents:9000,addonSubtotalCents:0,discountCents:0,totalCents:9000,available:true,issues:[],eligibleAddons:[],equipment:[]};
 const setup=renderToStaticMarkup(createElement(React.Fragment,null,
  createElement("div",null,"Subtotal ","$90.00"),createElement(CheckoutSetupCharge,{feeCents:1500}),
  createElement("div",null,"Total ","$105.00"),createElement(CheckoutDepositBasis,{percent:50,depositCents:4500})));
 assert.match(setup,/Subtotal \$90\.00/);
 assert.match(setup,/Setup and teardown<\/span><strong>\+\$15\.00/);
 assert.match(setup,/Total \$105\.00/);
 assert.match(setup,/50% deposit on eligible charges due now · setup excluded/);
 const without=renderToStaticMarkup(createElement(MixedRentalCartSummary,{selections,packages:[packageDef],quote,error:"",loading:false,changing:false,onQuantity:()=>{},names:{},setupFeeCents:0}));
 assert.doesNotMatch(without,/Includes the selected setup estimate|Setup and teardown estimate/);
});

test("actual package quote fields carry setup selection without customer accepted amounts",()=>{
 assert.deepEqual(packageQuoteSetupFields(true,true,[tableId,chairId]),{setupSelected:true,setupProductIds:[tableId,chairId]});
 assert.deepEqual(packageQuoteSetupFields(true,false,[],true),{setupSelected:true,setupProductIds:undefined});
 assert.deepEqual(packageQuoteSetupFields(false,true,[tableId]),{setupSelected:false,setupProductIds:undefined});
});
