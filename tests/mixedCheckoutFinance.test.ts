import * as orderSummary from "../lib/checkoutOrderSummary.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {calculateMixedCheckoutFinance,mixedPackageTaxLines} from "../lib/mixedCheckoutFinance.ts";
import type {BookingTaxProvider} from "../lib/bookingTax.ts";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as deliveryPricing from "../lib/rentalDeliveryPricing.ts";
import * as deliveryRules from "../lib/rentalDeliveryRules.ts";
import * as setupService from "../lib/rentalSetupService.ts";
import * as finance from "../lib/mixedCheckoutFinance.ts";
import * as cart from "../lib/mixedRentalCart.ts";
import * as schedule from "../lib/packageAvailability.ts";
import {combinedEligibleAllocation} from "../lib/pricing/paymentAllocation.ts";
import * as setupAdapter from "../lib/financial/setupCheckoutAdapter.ts";
import * as checkoutObservability from "../lib/checkoutObservability.ts";
import * as stripeTaxCodes from "../lib/stripeTaxCodes.ts";
import * as packageSetupRestriction from "../lib/packageSetupRestriction.ts";

const manual={taxEnabled:true,calculationMethod:"manual" as const,displayMode:"exclusive" as const,manualTaxRateBasisPoints:1000,defaultInvoiceItemTaxable:true};
const unused:BookingTaxProvider=async()=>{throw Error("Unexpected automatic-tax call");};
const parts=[
 {inventoryItemId:"table",quantity:4,listUnitPriceCents:1000,taxable:true},
 {inventoryItemId:"chair",quantity:24,listUnitPriceCents:250,taxable:false},
];
const delivery={id:"delivery",amountCents:2500,taxable:true};

test("restricted mixed setup estimates use only direct quantities, including overlapping package items",()=>{
 const selections=[{kind:"package" as const,id:"package",quantity:2},{kind:"rental" as const,id:"table",quantity:4},{kind:"rental" as const,id:"chair",quantity:24}];
 const equipment=cart.mixedCartEquipment(selections,new Map([["package",[{inventoryItemId:"table",quantity:2}]]]));
 assert.deepEqual(equipment,[{inventoryItemId:"table",quantity:8},{inventoryItemId:"chair",quantity:24}]);
 const direct=cart.mixedCartSetupEquipment(selections,equipment,true);
 assert.deepEqual(direct,[{inventoryItemId:"table",quantity:4},{inventoryItemId:"chair",quantity:24}]);
 const rule={enabled:true,name:"Furniture setup",description:null,minimumChargeCents:1500,pricesByCategory:{Tables:300,Chairs:50}};
 const quote=setupService.quoteSetupServiceSelection(rule,{selectedProductIds:["table","chair"],equipment:direct.map(row=>({...row,category:row.inventoryItemId==="table"?"Tables":"Chairs"}))});
 assert.equal(quote.feeCents,2400);
 assert.equal(quote.minimumChargeAdjustmentCents,0);
 assert.equal(setupService.quoteSetupServiceSelection(rule,{selectedProductIds:["table"],equipment:direct.map(row=>({...row,category:row.inventoryItemId==="table"?"Tables":"Chairs"}))}).feeCents,1500);
 assert.deepEqual(cart.mixedCartSetupEquipment(selections.filter(line=>line.kind!=="package"),direct,true),direct);
 assert.deepEqual(cart.mixedCartSetupEquipment(selections.filter(line=>line.kind==="package"),equipment,true),[]);
 assert.deepEqual(cart.mixedCartSetupEquipment(selections,equipment,false),equipment);
});

test("mixed-tax package is charged once alongside direct rentals and one delivery",async()=>{
 const packageLines=mixedPackageTaxLines("seating",9000,parts,true);
 const quote=await calculateMixedCheckoutFinance({lines:[{id:"house",amountCents:19500,taxable:true},
  {id:"table",amountCents:2000,taxable:true},...packageLines],delivery,discountCents:0,discountIncludesDelivery:false,settings:manual,exempt:false,depositPercent:25},unused);
 assert.equal(quote.subtotalCents,30500);
 assert.equal(quote.deliveryFeeCents,2500);
 assert.equal(quote.taxableSubtotalCents,27600);
 assert.equal(quote.taxCents,2760);
 assert.equal(quote.totalCents,35760);
 assert.equal(quote.depositCents,8250);
 assert.equal(quote.remainingBalanceCents,27510);
});

test("coupon uses selected direct lines and excludes included parts, fees and add-ons",async()=>{
 const lines=[{id:"direct",amountCents:10000,taxable:true},...mixedPackageTaxLines("seating",18001,parts,false),
  {id:"addon",amountCents:250,taxable:false,discountEligible:false}];
 const quote=await calculateMixedCheckoutFinance({lines,delivery,discountCents:1000,discountIncludesDelivery:false,settings:manual,exempt:false,depositPercent:100},unused);
 assert.equal(quote.subtotalCents,28251);
 assert.equal(quote.snapshot.lines.find(line=>line.id==="direct")?.discountCents,1000);
 assert.ok(quote.snapshot.lines.filter(line=>line.id!=="direct").every(line=>line.discountCents===0));
 // Full payment includes tax, as required by the payment allocation contract.
 assert.equal(quote.depositCents,quote.totalCents);
 assert.equal(quote.remainingBalanceCents,0);
});

test("automatic tax receives discounted component allocations and preserves individual tax codes",async()=>{
 const lines=mixedPackageTaxLines("seating",9001,parts.map(part=>({...part,taxCode:"txcd_10000000"})),true);
 const quote=await calculateMixedCheckoutFinance({lines,delivery:{...delivery,taxable:false},discountCents:1001,discountIncludesDelivery:true,
  settings:{...manual,calculationMethod:"automatic"},exempt:false,depositPercent:33},async taxable=>{
   assert.equal(taxable.length,1);
   assert.equal(taxable[0].taxCode,"txcd_10000000");
   assert.ok(taxable[0].amountCents<3601);
   return {calculationId:"fixture",lines:taxable.map(line=>({id:line.id,taxCents:321}))};
  });
 assert.equal(quote.taxCents,321);
 assert.equal(quote.totalCents,10821);
 assert.equal(quote.depositCents+quote.remainingBalanceCents,10821);
});

test("fully discounted zero-tax quote and invalid amounts fail safely",async()=>{
 const input={lines:mixedPackageTaxLines("seating",9000,parts,true),delivery:{...delivery,amountCents:0},
  discountCents:9000,discountIncludesDelivery:false,settings:{...manual,taxEnabled:false},exempt:false,depositPercent:100};
 assert.equal((await calculateMixedCheckoutFinance(input,unused)).totalCents,0);
 await assert.rejects(calculateMixedCheckoutFinance({...input,discountCents:9001},unused),/reconciled/);
 await assert.rejects(calculateMixedCheckoutFinance({...input,depositPercent:NaN},unused),/reconciled/);
});

test("setup principal and attributable tax are excluded from a percentage deposit",async()=>{
 const quote=await calculateMixedCheckoutFinance({lines:[{id:"rental",amountCents:1000,taxable:false},{id:"rental_setup_service",amountCents:1500,taxable:false}],delivery:{id:"delivery",amountCents:0,taxable:false},discountCents:0,discountIncludesDelivery:false,settings:{...manual,taxEnabled:false},exempt:false,depositPercent:50,depositExcludedLineIds:new Set(["rental_setup_service"])},unused);
 assert.equal(quote.totalCents,2500);assert.equal(quote.depositCents,500);assert.equal(quote.remainingBalanceCents,2000);
});

test("Seating for 24 package setup selections preserve the approved financial matrix",async()=>{
 const scenarios=[
  {name:"neither",rental:9000,setup:0,total:9000},
  {name:"tables only",rental:9000,setup:1500,total:10500},
  {name:"chairs only",rental:9000,setup:1500,total:10500},
  {name:"both",rental:9000,setup:2400,total:11400},
 ];
 for(const scenario of scenarios){
  const lines=[{id:"package",amountCents:scenario.rental,taxable:false},...(scenario.setup?[{id:"rental_setup_service",amountCents:scenario.setup,taxable:false}]:[])];
  const quote=await calculateMixedCheckoutFinance({lines,delivery:{id:"delivery",amountCents:0,taxable:false},discountCents:0,discountIncludesDelivery:false,settings:{...manual,taxEnabled:false},exempt:false,depositPercent:50,depositExcludedLineIds:scenario.setup?new Set(["rental_setup_service"]):undefined},unused);
  assert.equal(quote.totalCents,scenario.total,scenario.name);
  assert.equal(quote.depositCents,4500,scenario.name);
  assert.equal(quote.remainingBalanceCents,scenario.total-4500,scenario.name);
 }
});

test("server quote resolves tenant packages and eligible accessories and rejects unsupported input",async()=>{
 const tenant="business",id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
 const packageId=id(1),house=id(2),equipmentId=id(3),accessory=id(4);
 let setupScenario=false,seasonalScenario=false,perProductSetup=false,staleCategory=false;
 const env:Record<string,string|undefined>={};
 const data:Record<string,unknown>={
  business_billing_settings:{tax_enabled:true,default_tax_rate_basis_points:1000},
  booking_settings:{rental_deposit_percent:25},customers:null,delivery_fee_settings:{delivery_taxable:true,enabled:true},inventory_item_booking_options:[],rental_setup_service_settings:{enabled:true,allow_package_setup:true,service_name:"Furniture setup",minimum_charge_cents:1500,prices_by_category:{Tables:300,Chairs:50}},
  rental_inventory_categories:[{id:id(7),name:"Tables",tax_code:null},{id:id(8),name:"Chairs",tax_code:null}],
 };
 const db={from(table:string){
  const q={then(resolve: (...args: any[]) => any){resolve({data:data[table],error:null});}};
  for(const method of ["select","eq","ilike","in","limit","maybeSingle","single"])Object.assign(q,{[method]:()=>q});
  return q;
 }};
 const modules:Record<string,unknown>={
  "./publicRentalPackages":{loadPublicRentalPackages:async(_db:unknown,business:string)=>business===tenant?[{
   card:{id:packageId,name:"Seating"},items:[{inventoryItemId:equipmentId,quantity:setupScenario?24:4}],revision:"2026-12-03T12:00:00Z",
   allowPromotions:true,priceForDate:()=>9000,
  }]:[]},
  "./seasonalFurnitureOffer":{loadSeasonalFurnitureOffer:async()=>seasonalScenario?{id:"seasonal",code:"christmas",deliveryDate:"2031-07-11",pickupDate:"2031-07-14",pricingDate:"2031-07-13",includedDays:4}:null,eligibleSeasonalFurniturePackages:(packages:unknown[])=>packages,seasonalPackagePrice:()=>({unitPriceCents:9000,basePriceCents:9000,additionalDayUnitPriceCents:0,extraDays:0})},
  "./mixedRentalCart":cart,"./packageAvailability":schedule,
  "./mobileRentalPreview":{previewMobileRentalAvailability:async()=>({available:true,conflicts:[],packageResources:[{required:1,available:1}]})},
  "./rentalDatePricing":{resolveRentalItemPrices:async(_db:unknown,input:{rentalItemIds:string[]})=>new Map(input.rentalItemIds.map(rentalId=>[rentalId,{
   item:{name:rentalId,category:staleCategory?"Legacy category text":rentalId===house?"Tables":"Chairs",category_id:rentalId===house?id(7):id(8),is_taxable:rentalId===house},finalRentalPriceCents:setupScenario?0:rentalId===house?19500:2500,baseUnitPriceCents:setupScenario?0:rentalId===house?19500:2500,totalUnitPriceCents:setupScenario?0:rentalId===house?19500:2500,
  }]))},
  "./customerAddonEligibility":{eligibleCustomerAddons:async()=>[{id:accessory,name:"Accessory",max_customer_quantity:1,default_unit_price_cents:1000,is_taxable:false}]},
  "./themedBannerEligibility":{loadBannerMatches:async()=>[]},
  "./electricalConfiguration":{loadElectricalSnapshot:async()=>({state:"unknown",items:[]}),publicElectricalSnapshot:(snapshot:unknown)=>snapshot},
  "./discounts":{validateRentalPromo:async()=>({ok:true,discountCents:500,discountId:"coupon",snapshot:{appliesTo:"selected_items"}})},
  "./promotionEligibility":{loadPromotionEligibility:async()=>({eligibleIds:new Set([house])})},
  "./deliveryQuote":{quoteBusinessDeliveryReadOnly:async()=>({enabled:true,eligible:true,feeCents:2500})},
  "./bookingTaxProvider":{},"./mixedCheckoutFinance":finance,"./checkoutOrderSummary":orderSummary,
  "./stripeTaxCodes":{...stripeTaxCodes,resolveRentalStripeTaxCode:()=>({taxCode:null})},
  "./rentalSetupService":setupService,
  "./rentalPaymentPolicy":{rentalPaymentModeFromDepositPercent:(percent:number)=>percent===0?{kind:"invoice_later"}:percent===100?{kind:"full_payment"}:{kind:"percentage_deposit",percent}},
  "./setupCheckoutGate":{setupServiceCheckoutEnabledForBusiness:()=>env.SETUP_SERVICE_CHECKOUT_ENABLED==="true",setupServicePerProductSelectionEnabledForBusiness:()=>perProductSetup},
  "./packageSetupRestriction":packageSetupRestriction,
  "./rentalDeliveryRules":deliveryRules,
  "./rentalDeliveryPricing":deliveryPricing,
  "./pricing/paymentAllocation":{combinedEligibleAllocation},
  "./financial/setupCheckoutAdapter":setupAdapter,
  "./checkoutObservability":checkoutObservability,
 };
 const exports:{quoteMixedCheckout?: (...args: any[]) => any}={};
 const source=readFileSync(new URL("../lib/mixedCheckoutQuote.ts",import.meta.url),"utf8");
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
  exports,process:{env},require:(name:string)=>{assert.ok(name in modules,name);return modules[name];},
 });
 const request={start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"renter@example.test",promoCode:"SAVE",selections:[
  {kind:"rental",id:house,quantity:1},{kind:"package",id:packageId,quantity:2},{kind:"addon",id:accessory,quantity:1},
 ]};
 const context={businessId:tenant,destination:{},onlinePaymentsReady:true,taxProvider:unused};
 const quote=await exports.quoteMixedCheckout!(db,context,request);
 assert.equal(quote.rentalSubtotalCents,37500);
 assert.equal(quote.subtotalCents,38500);
 assert.equal(quote.orderSummary.lines.reduce((sum:number,line:any)=>sum+line.amountCents,0),quote.subtotalCents);
 assert.ok(quote.orderSummary.lines.some((line:any)=>line.kind==="package"));
 assert.ok(quote.orderSummary.lines.some((line:any)=>line.kind==="accessory"));
 assert.equal(quote.deliveryFeeCents,2500);
 assert.equal(quote.taxCents,2150);
 assert.equal(quote.totalCents,42650);
 assert.equal(quote.depositCents,10125);
 assert.equal(quote.paymentAllocation.expectedPaymentCents,10125);
 await assert.rejects(exports.quoteMixedCheckout!(db,{...context,businessId:"other"},request),/package is unavailable/);
 await assert.rejects(exports.quoteMixedCheckout!(db,context,{...request,operators:[{}]}),/unavailable in mixed checkout/);
 await assert.rejects(exports.quoteMixedCheckout!(db,context,{...request,acceptedTotalCents:1}),/unsupported fields/);
 setupScenario=true;
 data.business_billing_settings={tax_enabled:false};
 data.booking_settings={rental_deposit_percent:50};
 const selection={...request,promoCode:undefined,selections:[
   {kind:"rental",id:house,quantity:4},{kind:"package",id:packageId,quantity:1},
 ]};
 await assert.rejects(exports.quoteMixedCheckout!(db,context,{...selection,setupSelected:true}),/not enabled/);
 env.SETUP_SERVICE_CHECKOUT_ENABLED="true";
 const purchased=await exports.quoteMixedCheckout!(db,context,{...selection,setupSelected:true});
 assert.equal(purchased.rentalSubtotalCents,9000);
 assert.deepEqual(purchased.setupService.quantities,{Tables:4,Chairs:24});
 assert.equal(purchased.setupService.feeCents,2400);
 assert.equal(purchased.totalCents,13900);
 assert.equal(purchased.depositCents,5750);
 assert.equal(purchased.remainingBalanceCents,8150);
 perProductSetup=true;
 staleCategory=true;
 const byProduct=async(selectedIds:string[],cart=selection.selections)=>exports.quoteMixedCheckout!(db,context,{...selection,selections:cart,setupSelected:selectedIds.length>0,setupProductIds:selectedIds});
 const tablesOnly=await byProduct([house]);
 assert.equal(tablesOnly.setupService.feeCents,1500);
 assert.equal(tablesOnly.setupService.minimumChargeAdjustmentCents,300);
 assert.equal(tablesOnly.setupService.selectedProducts[0].category,"Tables");
 assert.equal(tablesOnly.depositCents,5750);
 const chairsOnly=await byProduct([equipmentId]);
 assert.equal(chairsOnly.setupService.feeCents,1500);
 assert.equal(chairsOnly.setupService.minimumChargeAdjustmentCents,300);
 const both=await byProduct([house,equipmentId]);
 assert.equal(both.setupService.feeCents,2400);
 assert.equal(both.setupService.minimumChargeAdjustmentCents,0);
 assert.equal(both.setupService.invoiceLineAllocations.reduce((sum:number,line:{grossCents:number})=>sum+line.grossCents,0),2400);
 const doubled=await byProduct([house,equipmentId],[{kind:"rental",id:house,quantity:4},{kind:"package",id:packageId,quantity:2}]);
 assert.equal(doubled.setupService.selectedProducts.find((product:{inventoryItemId:string})=>product.inventoryItemId===equipmentId).quantity,48);
 assert.equal(doubled.setupService.feeCents,3600);
 assert.notEqual(doubled.setupService.selectionFingerprint,both.setupService.selectionFingerprint);
 const overlapping=await byProduct([equipmentId],[{kind:"rental",id:equipmentId,quantity:2},{kind:"package",id:packageId,quantity:1}]);
 assert.equal(overlapping.setupService.selectedProducts[0].quantity,26);
 assert.equal(overlapping.setupService.feeCents,1500);
 const setupSettings=data.rental_setup_service_settings as {product_overrides?:Record<string,number|null>};
 setupSettings.product_overrides={[equipmentId]:0};
 const complimentary=await byProduct([house,equipmentId]);
 assert.equal(complimentary.setupService.feeCents,1500);
 assert.equal(complimentary.setupService.selectedProducts.find((product:{inventoryItemId:string})=>product.inventoryItemId===equipmentId).overrideMode,"complimentary");
 delete setupSettings.product_overrides;
 await assert.rejects(byProduct([house],[{kind:"package",id:packageId,quantity:1}]),/does not match the current cart/);
 await assert.rejects(byProduct([id(99)]),/does not match the current cart/);
 await assert.rejects(byProduct([house,house]),/does not match the current cart/);
 await assert.rejects(exports.quoteMixedCheckout!(db,context,{...selection,setupSelected:false,setupProductIds:[house]}),/does not match the current cart/);
 (data.rental_setup_service_settings as Record<string,unknown>).allow_package_setup=false;
 data.business_billing_settings={tax_enabled:true,tax_calculation_method:"manual",default_tax_rate_basis_points:1000};
 (data.rental_setup_service_settings as Record<string,unknown>).taxable=true;
 const mixedDirect=[{kind:"rental",id:house,quantity:4},{kind:"rental",id:equipmentId,quantity:24},{kind:"package",id:packageId,quantity:1}];
 const restrictedBase=await byProduct([],mixedDirect);
 const restrictedBoth=await byProduct([house,equipmentId],mixedDirect);
 assert.deepEqual(restrictedBoth.setupService.selectedProducts.map((row:{quantity:number})=>row.quantity),[4,24]);
 assert.equal(restrictedBoth.setupService.feeCents,2400);
 assert.equal(restrictedBoth.totalCents-restrictedBase.totalCents,2640);
 assert.equal(restrictedBoth.taxCents-restrictedBase.taxCents,240);
 assert.equal(restrictedBoth.depositCents,restrictedBase.depositCents);
 assert.equal(restrictedBoth.remainingBalanceCents-restrictedBase.remainingBalanceCents,2640);
 const doubledPackage=await byProduct([house,equipmentId],[...mixedDirect.slice(0,2),{kind:"package",id:packageId,quantity:2}]);
 assert.equal(doubledPackage.setupService.feeCents,2400);
 const moreDirectChairs=await byProduct([house,equipmentId],[mixedDirect[0],{kind:"rental",id:equipmentId,quantity:48},mixedDirect[2]]);
 assert.equal(moreDirectChairs.setupService.feeCents,3600);
 const removedDirectChairs=await byProduct([house],[mixedDirect[0],mixedDirect[2]]);
 assert.equal(removedDirectChairs.setupService.feeCents,1500);
 await assert.rejects(byProduct([equipmentId],[mixedDirect[0],mixedDirect[2]]),/does not match the current cart/);
 await assert.rejects(byProduct([equipmentId],[{kind:"package",id:packageId,quantity:1}]),/temporarily unavailable/);
 (data.rental_setup_service_settings as Record<string,unknown>).allow_package_setup=true;
 (data.rental_setup_service_settings as Record<string,unknown>).taxable=false;
 data.business_billing_settings={tax_enabled:false};
 perProductSetup=false;
 (data.rental_setup_service_settings as Record<string,unknown>).allow_package_setup=false;
 const restrictedOrderLevel=await exports.quoteMixedCheckout!(db,context,{...selection,selections:mixedDirect,setupSelected:true});
 assert.equal(restrictedOrderLevel.setupService.feeCents,2400);
 assert.deepEqual(restrictedOrderLevel.setupService.quantities,{Tables:4,Chairs:24});
 await assert.rejects(exports.quoteMixedCheckout!(db,context,{...selection,selections:[{kind:"package",id:packageId,quantity:1}],setupSelected:true}),/temporarily unavailable/);
 (data.rental_setup_service_settings as Record<string,unknown>).allow_package_setup=true;
 staleCategory=false;
 const declined=await exports.quoteMixedCheckout!(db,context,{...selection,setupSelected:false});
 assert.equal(declined.setupService.selected,false);
 assert.equal(declined.setupService.feeCents,0);
 assert.equal(declined.totalCents,11500);
 assert.equal(declined.depositCents,5750);
 assert.equal(declined.remainingBalanceCents,5750);
 data.rental_delivery_rules=[{active:true,categories:[],minimum_rental_subtotal_cents:10000}];
 await assert.rejects(exports.quoteMixedCheckout!(db,context,{...selection,setupSelected:true}),/minimum rental order/);
 seasonalScenario=true;
 data.rental_delivery_rules=[{active:true,categories:[],minimum_rental_subtotal_cents:0}];
 const seasonalRequest={...request,start:"2031-07-11T09:00",end:"2031-07-14T17:00",offer:"christmas",promoCode:undefined,selections:[{kind:"package",id:packageId,quantity:1}]};
 const seasonalQuote=await exports.quoteMixedCheckout!(db,context,seasonalRequest);
 assert.equal(seasonalQuote.lines[0].unitPriceCents,9000);
 assert.equal(seasonalQuote.seasonalOffer.code,"christmas");
 assert.equal(seasonalQuote.snapshot.seasonalOffer.pricingDate,"2031-07-13");
 await assert.rejects(exports.quoteMixedCheckout!(db,context,{...seasonalRequest,selections:request.selections}),/Seasonal mixed carts are unavailable/);
});

test("accepted setup uses product eligibility and minimum once, with no repricing",()=>{
 const rule={enabled:true,name:"Furniture setup",description:null,minimumChargeCents:1500,pricesByCategory:{Tables:300,Chairs:50},productOverrides:{blocked:null}};
 const quantities=setupService.groupSetupQuantities([
   {id:"a",category:"Tables",quantity:2},{id:"b",category:"Tables",quantity:1},
   {id:"blocked",category:"Tables",quantity:5},{id:"c",category:"Chairs",quantity:1},
 ],rule.productOverrides);
 const price=setupService.calculateSetupServiceFee(rule,quantities);
 assert.deepEqual(price,{eligible:true,feeCents:1500});
 const saved={setupService:setupService.setupServiceSnapshot(rule,quantities,price.feeCents,true)};
 rule.minimumChargeCents=2000;
 rule.pricesByCategory.Tables=9000;
 assert.equal(setupService.readAcceptedRentalSetup(saved)?.feeCents,1500);
 assert.deepEqual(setupService.readAcceptedRentalSetup(saved)?.equipment.map(({key,quantity})=>[key,quantity]),[["Tables",3],["Chairs",1]]);
 assert.equal(setupService.calculateSetupServiceFee(rule,{blocked:5}).eligible,false);
 assert.equal(setupService.readAcceptedRentalSetup({}),null);
});

test("furniture setup applies physical-unit rates and the configured minimum",()=>{
 const rule={enabled:true,name:"Furniture setup",description:null,minimumChargeCents:1500,pricesByCategory:{Chairs:50,Tables:300}};
 assert.equal(setupService.calculateSetupServiceFee(rule,{Chairs:10}).feeCents,1500);
 assert.equal(setupService.calculateSetupServiceFee(rule,{Tables:2,Chairs:12}).feeCents,1500);
 assert.equal(setupService.calculateSetupServiceFee(rule,{Tables:4,Chairs:24}).feeCents,2400);
 assert.equal(setupService.calculateSetupServiceFee(rule,{Tables:10,Chairs:60}).feeCents,6000);
});

test("setup never adds unrelated tax to percentage deposits in either display mode",async()=>{
 const lines=[{id:"rental",amountCents:10000,taxable:true},{id:"rental_setup_service:product:table",amountCents:2000,taxable:true}];
 const input={lines,delivery:{id:"delivery",amountCents:0,taxable:false},discountCents:0,
  discountIncludesDelivery:false,settings:manual,exempt:false,depositPercent:50,
  depositExcludedLineIds:new Set(["rental_setup_service:product:table"])};
 for(const [displayMode,total,tax,deposit] of [
  ["exclusive",13200,1200,5000],["inclusive",12000,1091,4546],
 ] as const){
  const quote=await calculateMixedCheckoutFinance({...input,settings:{...manual,displayMode}},unused);
  assert.equal(quote.totalCents,total);
  assert.equal(quote.taxCents,tax);
  assert.equal(quote.depositCents,deposit);
  assert.equal(quote.remainingBalanceCents,total-deposit);
  const full=await calculateMixedCheckoutFinance({...input,settings:{...manual,displayMode},depositPercent:100},unused);
  assert.equal(full.depositCents,total);
 }
});
