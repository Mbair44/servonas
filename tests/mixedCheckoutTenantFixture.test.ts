import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as cart from "../lib/mixedRentalCart.ts";
import * as schedule from "../lib/packageAvailability.ts";
import * as finance from "../lib/mixedCheckoutFinance.ts";
import * as setup from "../lib/rentalSetupService.ts";
import * as deliveryRules from "../lib/rentalDeliveryRules.ts";
import {combinedEligibleAllocation} from "../lib/pricing/paymentAllocation.ts";
import * as setupAdapter from "../lib/financial/setupCheckoutAdapter.ts";
import * as checkoutObservability from "../lib/checkoutObservability.ts";

const tenant="00000000-0000-4000-8000-000000000001";
const packageId="00000000-0000-4000-8000-000000000002";
const table="00000000-0000-4000-8000-000000000003";
const chair="00000000-0000-4000-8000-000000000004";

export function tenantFixture(options:{discount?:boolean;discountCents?:number;taxLines?:Record<string,number>;depositPercent?:number;setupPricesByCategory?:Record<string,number>;setupMinimum?:number;deliveryError?:Error}={}){
 const data:Record<string,unknown>={
  business_billing_settings:{tax_enabled:Boolean(options.taxLines),tax_calculation_method:"automatic",default_tax_rate_basis_points:0,default_invoice_item_taxable:true},
  booking_settings:{rental_deposit_percent:options.depositPercent??50},customers:null,
  delivery_fee_settings:{delivery_taxable:false},rental_delivery_rules:null,
  rental_setup_service_settings:{enabled:true,service_name:"Setup and teardown",minimum_charge_cents:options.setupMinimum??1500,prices_by_category:options.setupPricesByCategory??{Tables:300,Chairs:50},product_overrides:{}},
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
  "./publicRentalPackages":{loadPublicRentalPackages:async(_db:unknown,business:string)=>business===tenant?[{card:{id:packageId,name:"Seating for 24"},items:[{inventoryItemId:table,quantity:4},{inventoryItemId:chair,quantity:24}],revision:"rev-seating-24",allowPromotions:true,priceForDate:()=>9000}]:[]},
  "./mixedRentalCart":cart,
  "./packageAvailability":schedule,
  "./mobileRentalPreview":{previewMobileRentalAvailability:async()=>({available:true,conflicts:[],packageResources:[{required:1,available:1}]})},
  "./rentalDatePricing":{resolveRentalItemPrice:async(_db:unknown,input:{rentalItemId:string})=>({item:{name:input.rentalItemId===table?"Tables":"Chairs",category:input.rentalItemId===table?"Tables":"Chairs",is_taxable:Boolean(options.taxLines),category_id:null},finalRentalPriceCents:input.rentalItemId===table?300:50})},
  "./customerAddonEligibility":{eligibleCustomerAddons:async()=>[]},
  "./discounts":{validateRentalPromo:async()=>options.discount?{ok:true,discountCents:options.discountCents??1140,discountId:"fixture-coupon",snapshot:{appliesTo:"order"}}:null},
  "./promotionEligibility":{loadPromotionEligibility:async()=>({eligibleIds:new Set<string>()})},
  "./deliveryQuote":{quoteBusinessDeliveryReadOnly:async()=>{if(options.deliveryError)throw options.deliveryError;return {eligible:true,feeCents:0};}},
  "./bookingTaxProvider":{bookingTaxProvider:()=>async(lines:any[])=>({calculationId:"fixture-tax",lines:lines.map(line=>({id:line.id,taxCents:options.taxLines?.[line.id]??0}))})},"./mixedCheckoutFinance":finance,
  "./stripeTaxCodes":{resolveRentalStripeTaxCode:()=>({taxCode:null})},
  "./rentalSetupService":setup,
  "./setupCheckoutGate":{setupServiceCheckoutEnabledForBusiness:()=>true,setupServicePerProductSelectionEnabledForBusiness:()=>true},
  "./packageSetupRestriction":{packageSetupTemporarilyUnavailable:()=>false,PACKAGE_SETUP_UNAVAILABLE_MESSAGE:"Setup and teardown services for this package are temporarily unavailable online. Please contact us for assistance."},
  "./rentalDeliveryRules":deliveryRules,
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
 for(const [percent,deposit,balance] of [[99,8661,1545],[100,10206,0],[0,0,10206]] as const){
  const fixture=tenantFixture({depositPercent:percent,discount:true,discountCents:1050,taxLines});
  const quote=await fixture.quote(fixture.db,{businessId:tenant,destination:{city:"Mesa",state:"AZ",postalCode:"85201",country:"US"},onlinePaymentsReady:true},base);
  assert.equal(quote.totalCents,10206);assert.equal(quote.depositCents,deposit);assert.equal(quote.remainingBalanceCents,balance);
 }
});
