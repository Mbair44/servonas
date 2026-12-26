import * as deliveryPricing from "../lib/rentalDeliveryPricing";
import * as orderSummary from "../lib/checkoutOrderSummary.ts";
import * as stripeTaxCodes from "../lib/stripeTaxCodes.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {electricalSnapshot,assessGenerator,type DeviceSpec} from "../lib/electricalRequirements.ts";
import * as cart from "../lib/mixedRentalCart.ts";
import * as schedule from "../lib/packageAvailability.ts";
import * as finance from "../lib/mixedCheckoutFinance.ts";
import * as setup from "../lib/rentalSetupService.ts";
import * as deliveryRules from "../lib/rentalDeliveryRules.ts";
import {combinedEligibleAllocation} from "../lib/pricing/paymentAllocation.ts";
import * as setupAdapter from "../lib/financial/setupCheckoutAdapter.ts";
import * as checkoutObservability from "../lib/checkoutObservability.ts";
import * as packageSetupRestriction from "../lib/packageSetupRestriction.ts";

const tenant="00000000-0000-4000-8000-000000000001";
const packageId="00000000-0000-4000-8000-000000000002";
const secondPackageId="00000000-0000-4000-8000-000000000020";
const table="00000000-0000-4000-8000-000000000003";
const chair="00000000-0000-4000-8000-000000000004";

export function tenantFixture(options:{powered?:boolean;addons?:any[];banners?:any[];seasonal?:boolean;discount?:boolean;discountCents?:number;taxLines?:Record<string,number>;depositPercent?:number;setupPricesByCategory?:Record<string,number>;setupMinimum?:number;allowPackageSetup?:boolean;deliveryError?:Error;deliveryRules?:any[];deliveryMiles?:number;deliveryBaseCents?:number;packagePriceCents?:number;singleComponent?:boolean;taxRateBasisPoints?:number}={}){
 const data:Record<string,unknown>={
  business_billing_settings:{tax_enabled:Boolean(options.taxLines||options.taxRateBasisPoints),tax_calculation_method:"automatic",default_tax_rate_basis_points:0,default_invoice_item_taxable:true,default_stripe_tax_code:"txcd_99999999",default_service_stripe_tax_code:"txcd_20020018",default_addon_stripe_tax_code:"txcd_99999999",default_delivery_stripe_tax_code:"txcd_10000000"},
  booking_settings:{rental_deposit_percent:options.depositPercent??50},customers:null,
  delivery_fee_settings:{delivery_taxable:false,enabled:true},rental_delivery_rules:options.deliveryRules??[],
  rental_setup_service_settings:{enabled:true,allow_package_setup:options.allowPackageSetup??true,service_name:"Setup and teardown",minimum_charge_cents:options.setupMinimum??1500,prices_by_category:options.setupPricesByCategory??{Tables:300,Chairs:50},product_overrides:{}},
  inventory_item_booking_options:[],
 };
 const db={from(tableName:string){
  if(!(tableName in data))throw Error(`Unexpected Supabase table: ${tableName}`);
 const result:unknown={data:data[tableName],error:null};
  const query:any={};
  for(const method of ["select","eq","ilike","in","limit","order","maybeSingle","single"])query[method]=()=>query;
  query.then=(resolve:(value:unknown)=>unknown)=>Promise.resolve(resolve(result));
  return query;
 }} as any;
 const modules:Record<string,unknown>={
  "./publicRentalPackages":{loadPublicRentalPackages:async(_db:unknown,business:string,ids:string[])=>business===tenant?[
   {card:{id:packageId,name:"Seating for 24"},items:options.singleComponent?[{inventoryItemId:table,quantity:1}]:[{inventoryItemId:table,quantity:4},{inventoryItemId:chair,quantity:24}],revision:"rev-seating-24",allowPromotions:true,priceForDate:()=>options.packagePriceCents??9000},
   {card:{id:secondPackageId,name:"Extra tables"},items:[{inventoryItemId:table,quantity:2}],revision:"rev-extra-tables",allowPromotions:true,priceForDate:()=>5000},
  ].filter(pkg=>ids.includes(pkg.card.id)):[]},
  "./mixedRentalCart":cart,
  "./packageAvailability":schedule,
  "./mobileRentalPreview":{previewMobileRentalAvailability:async()=>({available:true,conflicts:[],packageResources:[{required:1,available:1}]})},
  "./rentalDatePricing":{resolveRentalItemPrices:async(_db:unknown,input:{rentalItemIds:string[]})=>new Map(input.rentalItemIds.map(id=>[id,{item:{name:id===table?"Tables":"Chairs",category:id===table?"Tables":"Chairs",is_taxable:Boolean(options.taxLines||options.taxRateBasisPoints),category_id:null},finalRentalPriceCents:id===table?300:50,baseUnitPriceCents:id===table?300:50,totalUnitPriceCents:id===table?300:50}]))},
  "./electricalConfiguration":{loadElectricalSnapshot:async(_db:unknown,_tenant:string,equipment:any[],answer:string|null,generator?:any)=>{
   const device:DeviceSpec={kind:"blower",count:1,voltage:120,amps:5,startingAmps:10,runningWatts:600,startingWatts:1200};
   const snapshot=electricalSnapshot(equipment.map(e=>({id:e.inventoryItemId,profile:{state:options.powered&&e.inventoryItemId===chair?"powered":"nonpowered",devices:options.powered&&e.inventoryItemId===chair?[device]:[]}})),equipment,Boolean(generator),answer);
   if(generator){
    const specifications={running_watts:10000,surge_watts:20000,voltage:120,circuits:[{voltage:120,amps:40,outlets:10,surgeAmps:80}]};
    snapshot.generator={catalogId:generator.id,quantity:generator.quantity,specifications};
    snapshot.assessment=assessGenerator(snapshot,specifications,generator.quantity);
   }
   return snapshot;
  },publicElectricalSnapshot:(s:unknown)=>s},
  "./themedBannerEligibility":{loadBannerMatches:async()=>options.banners??[]},
  "./customerAddonEligibility":{eligibleCustomerAddons:async(_db:unknown,input:any)=>(options.addons??[]).filter(a=>!a.is_power_generator||input.powerState==="powered")},
  "./seasonalFurnitureOffer":{loadSeasonalFurnitureOffer:async()=>options.seasonal?{id:"offer",code:"christmas",deliveryDate:"2031-07-11",pickupDate:"2031-07-14",pricingDate:"2031-07-13",includedDays:4}:null,
   eligibleSeasonalFurniturePackages:(packages:any[])=>packages,seasonalPackagePrice:()=>({unitPriceCents:9000,basePriceCents:9000,additionalDayUnitPriceCents:0,extraDays:0})},
  "./discounts":{validateRentalPromo:async()=>options.discount?{ok:true,discountCents:options.discountCents??1140,discountId:"fixture-coupon",snapshot:{appliesTo:"order"}}:null},
  "./promotionEligibility":{loadPromotionEligibility:async()=>({eligibleIds:new Set<string>()})},
  "./deliveryQuote":{quoteBusinessDeliveryReadOnly:async()=>{if(options.deliveryError)throw options.deliveryError;return {enabled:true,eligible:true,feeCents:options.deliveryBaseCents??0,distanceMiles:options.deliveryMiles??15,zoneBoundariesMiles:[20,30,40,50,75]};}},
  "./bookingTaxProvider":{bookingTaxProvider:()=>async(lines:any[])=>({calculationId:"fixture-tax",lines:lines.map(line=>({id:line.id,taxCents:options.taxRateBasisPoints===undefined?(options.taxLines?.[line.id]??0):Math.round(line.amountCents*options.taxRateBasisPoints/10000)}))})},"./mixedCheckoutFinance":finance,"./checkoutOrderSummary":orderSummary,
  "./stripeTaxCodes":{...stripeTaxCodes,resolveRentalStripeTaxCode:()=>({taxCode:"txcd_99999999"})},
  "./rentalSetupService":setup,
  "./setupCheckoutGate":{setupServiceCheckoutEnabledForBusiness:()=>true,setupServicePerProductSelectionEnabledForBusiness:()=>true},
  "./packageSetupRestriction":packageSetupRestriction,
  "./rentalDeliveryRules":deliveryRules,
  "./rentalDeliveryPricing":deliveryPricing,
  "./financial/setupCheckoutAdapter":setupAdapter,
  "./rentalPaymentPolicy":{rentalPaymentModeFromDepositPercent:(percent:number)=>percent===0?{kind:"invoice_later"}:percent===100?{kind:"full_payment"}:{kind:"percentage_deposit",percent}},
  "./pricing/paymentAllocation":{combinedEligibleAllocation},
  "./checkoutObservability":checkoutObservability,
 };
 type QuoteMixedCheckout=(...args:any[])=>Promise<any>;
 const exports:{quoteMixedCheckout?:QuoteMixedCheckout}={};
 const source=readFileSync(new URL("../lib/mixedCheckoutQuote.ts",import.meta.url),"utf8");
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,process:{env:{}},require:(name:string)=>{if(!(name in modules))throw Error(`Unexpected quote dependency: ${name}`);return modules[name];}});
 return {db,quote:exports.quoteMixedCheckout!};
}

test("authoritative standalone package quote expands tenant package equipment once",async()=>{
 const fixture=tenantFixture();
 const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},
  {start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",setupSelected:true,setupProductIds:[table,chair],selections:[{kind:"package",id:packageId,quantity:1}]});
 assert.deepEqual(quote.equipment,[{inventoryItemId:table,quantity:4},{inventoryItemId:chair,quantity:24}]);
 assert.equal(quote.rentalSubtotalCents,9000);
 assert.equal(quote.setupService.rawServiceSubtotalCents,2400);
 assert.equal(quote.setupService.feeCents,2400);
 assert.deepEqual(quote.setupService.selectedProducts.map((row:any)=>[row.inventoryItemId,row.quantity,row.unitRateCents]),[[table,4,300],[chair,24,50]]);
 assert.equal(quote.totalCents,11400);
 assert.equal(quote.depositCents,4500);
 assert.equal(quote.remainingBalanceCents,6900);
 assert.equal(quote.lines[0].revision,"rev-seating-24");
});

test("authoritative package quote prices each setup selection and excludes it from the 50% rental deposit",async()=>{
 const cases=[
  {name:"neither",selected:[],total:9000,deposit:4500,balance:4500},
  {name:"tables only",selected:[table],total:10500,deposit:4500,balance:6000},
  {name:"chairs only",selected:[chair],total:10500,deposit:4500,balance:6000},
  {name:"both",selected:[table,chair],total:11400,deposit:4500,balance:6900},
 ];
 for(const scenario of cases){
  const fixture=tenantFixture();
  const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},
   {start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",setupSelected:scenario.selected.length>0,setupProductIds:scenario.selected,selections:[{kind:"package",id:packageId,quantity:1}]});
  assert.equal(quote.totalCents,scenario.total,scenario.name);
  assert.equal(quote.depositCents,scenario.deposit,scenario.name);
  assert.equal(quote.remainingBalanceCents,scenario.balance,scenario.name);
 }
});

test("enabled package setup combines multiple packages, quantities and overlapping direct rentals once",async()=>{
 const fixture=tenantFixture({taxLines:{[`rental_setup_service:product:${table}`]:480,[`rental_setup_service:product:${chair}`]:240}});
 const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},{
  start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",setupSelected:true,setupProductIds:[table,chair],
  selections:[{kind:"package",id:packageId,quantity:2},{kind:"package",id:secondPackageId,quantity:3},{kind:"rental",id:table,quantity:2}],
 });
 assert.deepEqual(quote.setupService.selectedProducts.map((row:any)=>[row.inventoryItemId,row.quantity]),[[table,16],[chair,48]]);
 assert.deepEqual(Array.from(quote.orderSummary.lines,(line:any)=>line.kind),["package","package","rental","setup"]);
 assert.equal(quote.orderSummary.lines.reduce((sum:number,line:any)=>sum+line.amountCents,0),quote.subtotalCents);
 assert.equal(quote.setupService.rawServiceSubtotalCents,7200);
 assert.equal(quote.setupService.minimumChargeAdjustmentCents,0);
 assert.equal(quote.taxCents,720);
 assert.equal(quote.totalCents,41520);
 assert.equal(quote.depositCents,16800);
 assert.equal(quote.remainingBalanceCents,24720);
});

test("disabled package setup retains direct-only eligibility and one minimum",async()=>{
 const fixture=tenantFixture({allowPackageSetup:false});
 const context={businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true};
 const request={start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",setupSelected:true,setupProductIds:[table],
  selections:[{kind:"package",id:packageId,quantity:2},{kind:"rental",id:table,quantity:2}]};
 const quote=await fixture.quote(fixture.db,context,request);
 assert.equal(quote.setupService.selectedProducts[0].quantity,2);
 assert.equal(quote.setupService.rawServiceSubtotalCents,600);
 assert.equal(quote.setupService.minimumChargeAdjustmentCents,900);
 await assert.rejects(fixture.quote(fixture.db,context,{...request,selections:[{kind:"package",id:packageId,quantity:2}]}),/temporarily unavailable/);
});

test("authoritative quote failure carries a safe stage for production diagnostics",async()=>{
 const fixture=tenantFixture({deliveryError:new Error("destination_address_unverified")});
 await assert.rejects(fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},
  {start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",setupSelected:true,setupProductIds:[table],selections:[{kind:"package",id:packageId,quantity:1}]}),
  (error:any)=>error.stage==="inventory_and_delivery"&&error.message==="destination_address_unverified");
});

test("package setup and rental receive deterministic order-wide discount allocation",async()=>{
 const fixture=tenantFixture({discount:true});
 const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},
  {start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",promoCode:"SAVE10",setupSelected:true,setupProductIds:[table,chair],selections:[{kind:"package",id:packageId,quantity:1}]});
 assert.equal(quote.totalCents,10260);
 assert.equal(quote.depositCents,4050);
 assert.equal(quote.remainingBalanceCents,6210);
 assert.deepEqual(quote.snapshot.lines.filter((line:any)=>line.id.startsWith("rental_setup_service:product:")).map((line:any)=>[line.id,line.discountCents]),[[`rental_setup_service:product:${table}`,120],[`rental_setup_service:product:${chair}`,120]]);
});

test("package setup payment modes derive from the authoritative deposit setting",async()=>{
 const base={start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",promoCode:"SAVE10",setupSelected:true,setupProductIds:[table],selections:[{kind:"package",id:packageId,quantity:1}]};
 const taxLines={[`package:${packageId}:${table}`]:648,[`package:${packageId}:${chair}`]:0,[`rental_setup_service:product:${table}`]:86,["rental_setup_service:minimum"]:22};
 for(const [percent,deposit,balance] of [[99,8019,2187],[100,10206,0],[0,0,10206]] as const){
  const fixture=tenantFixture({depositPercent:percent,discount:true,discountCents:1050,taxLines});
  const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},base);
  assert.equal(quote.totalCents,10206);assert.equal(quote.depositCents,deposit);assert.equal(quote.remainingBalanceCents,balance);
 }
});

test("package and mixed checkout bind compatible generator and banner charges to tax and deposit",async()=>{
 const generatorId="00000000-0000-4000-8000-000000000005";
 const bannerId="00000000-0000-4000-8000-000000000006";
 for(const mixed of [false,true]){
  const fixture=tenantFixture({powered:true,addons:[{id:generatorId,name:"Generator",is_power_generator:true,default_unit_price_cents:2000,is_taxable:true,max_customer_quantity:2}],
   banners:[{id:bannerId,inventoryItemId:chair,name:"Banner",unitPriceCents:500,isTaxable:true}],
   taxLines:{[`addon:${generatorId}`]:160,[`banner:${bannerId}:${chair}`]:40}});
  const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},{
   start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",
   selections:[{kind:"package",id:packageId,quantity:1},...(mixed?[{kind:"rental",id:table,quantity:1}]:[]),{kind:"addon",id:generatorId,quantity:1}],
   themedBannerSelections:[{inventoryItemId:chair,bannerId}]
  });
  assert.equal(quote.electrical.deviceCount,24);
  assert.equal(quote.electrical.generator.catalogId,generatorId);
  assert.equal(quote.electrical.assessment,"insufficient");
  assert.equal(quote.taxCents,200);
  assert.equal(quote.totalCents,11700+(mixed?300:0));
  // Percentage deposits defer tax and exclude setup principal.
  assert.equal(quote.depositCents,mixed?5900:5750);
 }
});

test("furniture-only package cannot select a generator or incompatible banner",async()=>{
 const generatorId="00000000-0000-4000-8000-000000000005";
 const fixture=tenantFixture({addons:[{id:generatorId,is_power_generator:true,default_unit_price_cents:2000,max_customer_quantity:1}]});
 const context={businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true};
 const request={start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",selections:[{kind:"package",id:packageId,quantity:1},{kind:"addon",id:generatorId,quantity:1}]};
 await assert.rejects(fixture.quote(fixture.db,context,request));
 await assert.rejects(fixture.quote(fixture.db,context,{...request,selections:request.selections.slice(0,1),themedBannerSelections:[{inventoryItemId:chair,bannerId:generatorId}]}));
});

test("mixed checkout cannot price the same banner as a generic add-on and themed selection",async()=>{
 const bannerCatalogId="00000000-0000-4000-8000-000000000006";
 const fixture=tenantFixture({powered:true,addons:[{id:bannerCatalogId,name:"Birthday Banner",default_unit_price_cents:500,max_customer_quantity:1}],
  banners:[{id:"00000000-0000-4000-8000-000000000007",catalogId:bannerCatalogId,inventoryItemId:chair,name:"Birthday Banner",unitPriceCents:500,isTaxable:false}]});
 await assert.rejects(fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},{
  start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",
  selections:[{kind:"package",id:packageId,quantity:1},{kind:"addon",id:bannerCatalogId,quantity:1}],
  themedBannerSelections:[{inventoryItemId:chair,bannerId:"00000000-0000-4000-8000-000000000007"}]
 }));
});

test("Christmas fixed-date package checkout retains offer with accessories",async()=>{
 const addonId="00000000-0000-4000-8000-000000000007";
 const fixture=tenantFixture({seasonal:true,addons:[{id:addonId,name:"Accessory",default_unit_price_cents:500,is_taxable:false,max_customer_quantity:1}]});
 const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},{
  start:"2031-07-11T09:00",end:"2031-07-14T17:00",email:"fixture@example.test",offer:"christmas",
  selections:[{kind:"package",id:packageId,quantity:1},{kind:"addon",id:addonId,quantity:1}]
 });
 assert.equal(quote.seasonalOffer.code,"christmas");
 assert.equal(quote.rentalSubtotalCents,9000);
 assert.equal(quote.addonSubtotalCents,500);
});

test("package and mixed checkout resolve mileage override ahead of general zero and keep delivery non-taxable",async()=>{
 const rule={id:"rule",active:true,categories:["Tables","Chairs"],minimum_rental_subtotal_cents:4000,
  delivery_fee_override_cents:0,zone_overrides:{"20":2500,"30":5000,"40":10000,"50":15000,"75":20000}};
 for(const mixed of [false,true])for(const [miles,fee] of [[15,2500],[25,5000]] as const){
  const fixture=tenantFixture({deliveryRules:[rule],deliveryMiles:miles});
  const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},{
   start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",
   selections:[{kind:"package",id:packageId,quantity:1},...(mixed?[{kind:"rental",id:table,quantity:1}]:[])]
  });
  const subtotal=9000+(mixed?300:0);
  assert.equal(quote.deliveryFeeCents,fee);
  assert.equal(quote.deliveryPolicy.source,"zone");
  assert.equal(quote.totalCents,subtotal+fee);
  assert.equal(quote.depositCents,Math.round((subtotal+fee)/2));
  assert.equal(quote.snapshot.lines.find((line:any)=>line.id==="delivery")?.taxable,false);
 }
});
test("package checkout preserves explicitly free zone and rejects duplicate active rules",async()=>{
 const rule={id:"rule",active:true,categories:["Tables","Chairs"],minimum_rental_subtotal_cents:4000,
  delivery_fee_override_cents:null,zone_overrides:{"20":0}};
 const context={businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true};
 const request={start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",selections:[{kind:"package",id:packageId,quantity:1}]};
 const fixture=tenantFixture({deliveryRules:[rule]});
 assert.equal((await fixture.quote(fixture.db,context,request)).deliveryFeeCents,0);
 const duplicate=tenantFixture({deliveryRules:[rule,{...rule,id:"other"}]});
 await assert.rejects(duplicate.quote(duplicate.db,context,request));
});

test("furniture package minimum remains enforced after discount",async()=>{
 const fixture=tenantFixture({discount:true,discountCents:7500,deliveryRules:[{
  id:"rule",active:true,categories:["Tables","Chairs"],minimum_rental_subtotal_cents:4000,
  delivery_fee_override_cents:null,zone_overrides:{"20":2500}
 }]});
 await assert.rejects(fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},
  {start:"2031-07-11T09:00",end:"2031-07-11T17:00",email:"fixture@example.test",promoCode:"SAVE",selections:[{kind:"package",id:packageId,quantity:1}]}),/minimum rental order/);
});
