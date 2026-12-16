import test from "node:test";
import assert from "node:assert/strict";
import { standalonePackageCheckoutEnabled, mixedPackageCheckoutEnabled } from "../lib/mixedCheckoutGate.ts";
import { packageCheckoutAuthorization } from "../lib/mixedCheckoutGate.ts";
import { isStandaloneFurnitureQuote,isStandalonePackageQuote } from "../lib/standaloneFurnitureEligibility.ts";
import { reconcileSetupProductIds } from "../lib/setupSelectionFreshness.ts";
import { authoritativeQuoteFailureMessage } from "../lib/deliveryQuote.ts";
import {isCustomerRelevantPriceChange} from "../lib/mixedRentalPriceChange.ts";
import {safeCheckoutErrorCode,safeProviderErrorDetails} from "../lib/checkoutObservability.ts";
import {MixedCheckoutQuoteError} from "../lib/mixedCheckoutQuote.ts";

test("standalone and mixed package gates are independent and tenant scoped",()=>{
  const previous=Object.fromEntries(["STANDALONE_PACKAGE_CHECKOUT_ENABLED","STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS","MIXED_PACKAGE_CHECKOUT_ENABLED","MIXED_PACKAGE_CHECKOUT_BUSINESS_IDS"].map(key=>[key,process.env[key]]));
  process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED="true";
  process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS="tenant-a";
  delete process.env.MIXED_PACKAGE_CHECKOUT_ENABLED;
  assert.equal(standalonePackageCheckoutEnabled("tenant-a"),true);
  assert.equal(standalonePackageCheckoutEnabled("tenant-b"),false);
  assert.equal(mixedPackageCheckoutEnabled("tenant-a"),false);
  for(const [key,value] of Object.entries(previous))if(value===undefined)delete process.env[key];else process.env[key]=value;
});

test("unauthorized mixed carts return an actionable authorization result",()=>{
  const result=packageCheckoutAuthorization({packageCount:1,rentalCount:1,addonCount:0,mixedCheckoutEnabled:false,standalonePackageCheckoutEnabled:true});
  assert.equal(result.allowed,false);
  assert.match(result.message,/Online checkout for packages is not available/);
});

test("production-disabled mixed checkout preserves package setup choices and blocks package plus inflatable checkout",()=>{
  const setupProductIds=["table-id","chair-id"];
  const stillSelected=reconcileSetupProductIds(setupProductIds,["table-id","chair-id","inflatable-id"]);
  assert.deepEqual(stillSelected,setupProductIds);
  const result=packageCheckoutAuthorization({packageCount:1,rentalCount:1,addonCount:0,mixedCheckoutEnabled:false,standalonePackageCheckoutEnabled:true});
  assert.equal(result.allowed,false);
  assert.match(result.message,/Online checkout for packages is not available/);
});

test("authoritative setup quote failures are not mislabeled as delivery failures",()=>{
  assert.match(authoritativeQuoteFailureMessage(new Error("Setup pricing could not be verified.")),/final price/);
  assert.match(authoritativeQuoteFailureMessage(new Error("destination_address_unverified")),/verify that delivery address/);
});

test("price review notice requires an unchanged selection and a changed cart total",()=>{
 const previous={selection:'[["package","seating",1]]',context:'{"start":"2026-12-20","end":"2026-12-20","promoCode":"","offer":null}',stage:"cart_estimate" as const,totalCents:9000};
 assert.equal(isCustomerRelevantPriceChange(previous,{...previous}),false);
 assert.equal(isCustomerRelevantPriceChange(previous,{...previous,totalCents:10500}),true);
 assert.equal(isCustomerRelevantPriceChange(previous,{...previous,selection:'[["package","seating",2]]',totalCents:18000}),false);
 assert.equal(isCustomerRelevantPriceChange(previous,{...previous,context:'{"start":"2026-12-21","end":"2026-12-21","promoCode":"","offer":null}',totalCents:10500}),false);
 assert.equal(isCustomerRelevantPriceChange(previous,{...previous,stage:"authoritative_quote" as never,totalCents:10500}),false);
});

test("provider diagnostics retain safe Stripe code, parameter, and request ID but never messages",()=>{
 const error=Object.assign(new Error("private address and request body"),{type:"StripeInvalidRequestError",statusCode:400,requestId:"req_AbCdEf123456",raw:{code:"parameter_invalid_integer",param:"line_items[2][amount]",message:"private address"}});
 assert.deepEqual(safeProviderErrorDetails(error),{providerErrorType:"StripeInvalidRequestError",providerApiErrorCode:"parameter_invalid_integer",providerErrorParameter:"line_items[2][amount]",providerRequestId:"req_AbCdEf123456"});
 assert.doesNotMatch(JSON.stringify(safeProviderErrorDetails(error)),/private address|request body/);
 assert.deepEqual(safeProviderErrorDetails({type:"StripeError",raw:{code:"bad code",param:"private address contents"},requestId:"not-a-request"}),{providerErrorType:"StripeError"});
});

test("checkout diagnostics retain only safe provider codes and status",()=>{
 assert.equal(safeCheckoutErrorCode({code:"tax_calculation_failed",statusCode:400,message:"contains private request fields"}),"tax_calculation_failed_http_400");
 assert.equal(safeCheckoutErrorCode({code:"bad code",message:"sensitive"}),"unclassified");
 const wrapped=new MixedCheckoutQuoteError("tax_and_financial_quote",{code:"tax_calculation_failed",statusCode:400,message:"contains private request fields"});
 assert.equal(safeCheckoutErrorCode(wrapped),"tax_calculation_failed_http_400");
});

test("authorized standalone carts and enabled mixed carts are accepted by composition",()=>{
  assert.equal(packageCheckoutAuthorization({packageCount:1,rentalCount:0,addonCount:0,mixedCheckoutEnabled:false,standalonePackageCheckoutEnabled:true}).allowed,true);
  assert.equal(packageCheckoutAuthorization({packageCount:1,rentalCount:1,addonCount:0,mixedCheckoutEnabled:true,standalonePackageCheckoutEnabled:false}).allowed,true);
  assert.equal(packageCheckoutAuthorization({packageCount:1,rentalCount:0,addonCount:1,mixedCheckoutEnabled:false,standalonePackageCheckoutEnabled:true}).allowed,true);
});

test("checkout dispatch delegates package authorization to the tenant-aware handler",async()=>{
  const {readFile}=await import("node:fs/promises");
  const route=await readFile(new URL("../app/api/checkout/route.ts",import.meta.url),"utf8");
  assert.match(route,/mixedCheckoutPost/);
  assert.doesNotMatch(route,/Package checkout is not enabled for this tenant/);
});

test("standalone checkout remains furniture-only",async()=>{
  const {readFile}=await import("node:fs/promises");
  const route=await readFile(new URL("../app/api/public-booking/[businessSlug]/mixed-cart/checkout/route.ts",import.meta.url),"utf8");
  assert.match(route,/isStandalonePackageQuote\(quote\.lines\)/);
  assert.match(route,/selections\.length>0&&selections\.some\(line=>line\.kind==="package"\)&&selections\.every\(line=>line\.kind!=="rental"\)/);
});

test("package-contained inflatable does not authorize a separately selected mixed cart",()=>{
 const canonicalPackage=[{kind:"package",components:[{inventoryItemId:"inflatable",category:"Inflatables"}]}];
 assert.equal(isStandalonePackageQuote(canonicalPackage),true);
 assert.equal(isStandalonePackageQuote([...canonicalPackage,{kind:"rental",id:"extra",category:"Inflatables"}]),false);
});

test("standalone furniture classifier accepts canonical tables and chairs categories",()=>{
  assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[{category:"Tables"},{category:"Chairs"}]}]),true);
  assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[{category:"Inflatables"}]}]),false);
});

test("standalone gate accepts JSON-array and quoted production allow-list values",()=>{
  const oldEnabled=process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED;
  const oldIds=process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS;
  process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED="true";
  process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS='["tenant-a", "tenant-b"]';
  assert.equal(standalonePackageCheckoutEnabled("tenant-a"),true);
  process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS='"tenant-a"';
  assert.equal(standalonePackageCheckoutEnabled("tenant-a"),true);
  if(oldEnabled===undefined)delete process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED;else process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED=oldEnabled;
  if(oldIds===undefined)delete process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS;else process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS=oldIds;
});
