import test from "node:test";
import {verifyCheckoutDeliveryAddress} from "../lib/checkoutDeliveryAddress";
import {PGlite} from "@electric-sql/pglite";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {tenantFixture} from "./mixedCheckoutTenantFixture.test.ts";
import {issueMixedCheckoutIdentity,acceptServerMixedCheckout,verifyMixedCheckoutIdentity,identityFieldFingerprints,identityFieldMismatches} from "../lib/mixedCheckoutIdentity.ts";
import {rentalSetupInvoiceLines} from "../lib/rentalSetupService.ts";
import {authoritativeQuoteFailureMessage,isDeliveryQuoteFailure} from "../lib/deliveryQuote.ts";
import {CheckoutTiming} from "../lib/checkoutTiming.ts";

const tenant="00000000-0000-4000-8000-000000000001";
const packageId="00000000-0000-4000-8000-000000000002";
const table="00000000-0000-4000-8000-000000000003";
const chair="00000000-0000-4000-8000-000000000004";
const nodeRequire=createRequire(import.meta.url);

async function executeStandaloneHttpAcceptance(options:{rpcHandler?:(name:string,params:any)=>Promise<any>;discount?:boolean;discountCents?:number;selectedSetupProductIds?:string[];taxLines?:Record<string,number>;depositPercent?:number;selections?:any[];expected?:{total:number;deposit:number;balance:number};setupPricesByCategory?:Record<string,number>;setupMinimum?:number;expectedTax?:{lines:any[];subtotal:number;total:number};packageComponentCategory?:string;date?:string;addressCase?:"wrong_city"|"wrong_zip"|"wrong_street"|"invalid_place"}={}){
 const previousGate=process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED,previousIds=process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS,previousCheckout=process.env.SETUP_SERVICE_CHECKOUT_ENABLED;
 process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED="true";process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS=tenant;process.env.SETUP_SERVICE_CHECKOUT_ENABLED="true";
 const isMixed=Boolean(options.selections&&options.selections.length>1);
 const fixture=tenantFixture({discount:options.discount,discountCents:options.discountCents??(isMixed?2520:options.selectedSetupProductIds?.length===1?1050:undefined),taxLines:options.taxLines,depositPercent:options.depositPercent,setupPricesByCategory:options.setupPricesByCategory,setupMinimum:options.setupMinimum});
 const bookingRpcPayloads:any[]=[];const paymentRequests:any[]=[];
 const baseDb:any=fixture.db;
 const db={
  from(name:string){
   if(name==="business_payment_accounts")return chain({provider_account_id:"acct_fixture",charges_enabled:true,payouts_enabled:true,onboarding_status:"complete"});
   if(name==="business_website_settings")return chain({custom_domain:null,domain_status:null,status:"active"});
   if(name==="bookings")return chain({booking_number:4242});
   return baseDb.from(name);
  },
  rpc:async(name:string,params:any)=>{bookingRpcPayloads.push({name,params});if(options.rpcHandler)return options.rpcHandler(name,params);if(name==="finalize_mixed_checkout_with_confirmation_event")return {data:"finalized",error:null};return {data:{status:params?.p_quote?.depositCents===0?"invoice_later":"pending_payment",booking_id:"booking-http-fixture"},error:null};}
 };
 function chain(data:unknown){const q:any={};for(const method of ["select","eq","ilike","in","limit","order","maybeSingle","single"])q[method]=()=>q;q.then=(resolve:(value:unknown)=>unknown)=>Promise.resolve(resolve({data,error:null}));return q;}
 const destination={streetAddress:"123 Main",city:"Mesa",state:"AZ",postalCode:"85201",country:"US",formattedAddress:"123 Main, Mesa, AZ 85201",unit:"",latitude:33,longitude:-112};
 const selectedSetupProductIds=options.selectedSetupProductIds??[table,chair];
 const selections=options.selections??[{kind:"package",id:packageId,quantity:1}];
 const date=options.date??"2031-07-11";
 if(options.date)Object.assign(destination,{city:"Gilbert",postalCode:"85234"});
 const quote=await fixture.quote(db as any,{businessId:tenant,destination,onlinePaymentsReady:true,connectedAccountId:"acct_fixture"},{start:date+"T09:00",end:date+"T17:00",email:"fixture@example.test",promoCode:options.discount?"SAVE10":undefined,setupSelected:selectedSetupProductIds.length>0,setupProductIds:selectedSetupProductIds,selections});
 if(options.packageComponentCategory)for(const line of quote.lines)if(line.kind==="package")line.components?.forEach((component:any)=>component.category=options.packageComponentCategory);
 const configuredPercent=options.depositPercent??50;
 const expected=options.expected??(options.taxLines?{total:10206,deposit:configuredPercent===100?10206:configuredPercent===0?0:configuredPercent===99?8019:4050,balance:configuredPercent===100?0:configuredPercent===0?10206:configuredPercent===99?2187:6156}:selectedSetupProductIds.length===1?{total:9450,deposit:4050,balance:5400}:{...(options.discount?{total:10260,deposit:4050,balance:6210}:{total:11400,deposit:4500,balance:6900})});
 assert.equal(quote.totalCents,expected.total);assert.equal(quote.depositCents,expected.deposit);assert.equal(quote.remainingBalanceCents,expected.balance);
 if(selections.length===3){
  assert.deepEqual(quote.equipment,[{inventoryItemId:table,quantity:10},{inventoryItemId:chair,quantity:60}]);
  assert.deepEqual(quote.setupService.selectedProducts.map((row:any)=>[row.inventoryItemId,row.quantity,row.unitRateCents]),selectedSetupProductIds.length===1?[[table,10,120]]:[[table,10,300],[chair,60,50]]);
  assert.equal(quote.setupService.rawServiceSubtotalCents,selectedSetupProductIds.length===1?1200:6000);assert.equal(quote.setupService.minimumChargeAdjustmentCents,selectedSetupProductIds.length===1?300:0);
 }
 const secret="fixture-secret-at-least-thirty-two-bytes";
 const sessionId="00000000-0000-4000-8000-000000000099";
 const window={selections,firstName:"Fixture",lastName:"Customer",email:"fixture@example.test",phone:"555",address:"123 Main",city:options.date?"Gilbert":"Mesa",zipCode:options.date?"85234":"85201",rentalDate:date,rentalEndDate:date,startTime:"09:00",endTime:"17:00"};
 const expiresAt=Date.now()+60000;
 const identity=issueMixedCheckoutIdentity(secret,{businessId:tenant,verifiedCheckoutSessionId:sessionId,expiresAt},{window,quote,account:configuredPercent===0?null:"acct_fixture"});
 const modules:Record<string,unknown>={
  "@/lib/website-builder/booking-server":{verifyLiveWebsiteBooking:async()=>false},
  "@/lib/checkoutDeliveryAddress":{verifyCheckoutDeliveryAddress:(business:string,entered:any,place:unknown)=>
   verifyCheckoutDeliveryAddress(business,entered,place,{verifyPlace:async(_business,id)=>id==="fixture-place"?destination:null})},
  "@/lib/checkoutTiming":{CheckoutTiming},
  "@/lib/checkoutTaxNotification":{notifyCheckoutTaxReview:async()=>({status:"sent"})},
  "next/server":{NextResponse:{json:(value:unknown,init?:ResponseInit)=>{
   const response=Response.json(value,init);
   return Object.assign(response,{cookies:{set:()=>undefined}});
  }}},
  "@/app/book/[businessSlug]/loadPublicBookingData":{loadPublicBookingSettings:async()=>({business_id:tenant})},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>db},
  "@/lib/mixedCheckoutGate":{mixedPackageCheckoutEnabled:()=>selections.length>1,standalonePackageCheckoutEnabled:()=>true,mixedPackageCheckoutDisabledMessage:"disabled"},
  "@/lib/mixedRentalCart":(await import("../lib/mixedRentalCart.ts")),
  "@/lib/mixedCheckoutQuote":{quoteMixedCheckout:async()=>quote},
  "@/lib/mixedCheckoutIdentity":{issueMixedCheckoutIdentity,verifyMixedCheckoutIdentity,acceptServerMixedCheckout,identityFieldFingerprints,identityFieldMismatches},
  "@/lib/mixedCheckoutStripe":{startOrRecoverMixedStripe:async(_db:any,_stripe:any,input:any)=>{paymentRequests.push(input);return {kind:"checkout",url:"https://stripe.test/session"};}},
  "@/lib/stripeConnect":{stripeClient:()=>({})},
  "@/lib/rentalPaymentPolicy":{rentalPublicPaymentPolicy:()=>({onlinePaymentsReady:configuredPercent>0})},
  "@/lib/googleAddress":{verifyGooglePlace:async()=>destination},
  "@/lib/rentalSetupService":{readAcceptedRentalSetup:()=>quote.setupService},
  "@/lib/setupCheckoutGate":{setupServiceCheckoutEnabledForBusiness:()=>true},
  "@/lib/standaloneFurnitureEligibility":await import("../lib/standaloneFurnitureEligibility.ts"),
  "@/lib/tenantCheckoutOrigin":{resolveTenantCheckoutReturnOrigin:()=>({origin:"https://fixture.test",usesTenantDomain:false})},
  "@/lib/checkoutObservability":{checkoutAttemptId:()=>"fixture-attempt",logCheckoutStage:()=>undefined,safeCheckoutErrorCode:()=>"fixture_error",safeProviderErrorDetails:()=>({})},
  "@/lib/packageSetupRestriction":{PACKAGE_SETUP_UNAVAILABLE_MESSAGE:"Setup and teardown services for this package are temporarily unavailable online. Please contact us for assistance."},
  "@/lib/deliveryQuote":{quoteDelivery:async()=>({feeCents:0,taxCents:0}),authoritativeQuoteFailureMessage,isDeliveryQuoteFailure},
 };
 const exports:any={};const source=readFileSync(new URL("../app/api/public-booking/[businessSlug]/mixed-cart/checkout/route.ts",import.meta.url),"utf8");
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,{exports,require:(name:string)=>name==="node:crypto"?nodeRequire("node:crypto"):(name in modules?modules[name]:(()=>{throw Error(`Unexpected route dependency: ${name}`)})()),process:{env:{MIXED_CHECKOUT_IDENTITY_SECRET:secret,STRIPE_SECRET_KEY:"test",NEXT_PUBLIC_SITE_URL:"https://fixture.test"}},URL,Request,Response,console});
 const payload={action:"submit",selections:window.selections,start:date+"T09:00",end:date+"T17:00",email:window.email,firstName:window.firstName,lastName:window.lastName,phone:window.phone,googlePlaceId:options.addressCase==="invalid_place"?"invalid":"fixture-place",destination:{...destination,...(options.addressCase==="wrong_city"?{city:"Chandler"}:options.addressCase==="wrong_zip"?{postalCode:"00000"}:options.addressCase==="wrong_street"?{streetAddress:"456 Other"}:{})},promoCode:options.discount?"SAVE10":undefined,setupSelected:selectedSetupProductIds.length>0,setupProductIds:selectedSetupProductIds,identity,expiresAt,agreementAccepted:true};
 const quoteRequest=new Request("https://fixture.test/api/public-booking/fixture/mixed-cart/checkout",{method:"POST",headers:{"content-type":"application/json",cookie:`servonas-mixed-checkout=${sessionId}`},body:JSON.stringify({...payload,action:"quote",agreementAccepted:false})});
 const quoteResponse=await exports.POST(quoteRequest,{params:Promise.resolve({businessSlug:"fixture"})});
 const quoted=await quoteResponse.json();
 if(options.addressCase){
  assert.equal(quoteResponse.status,400,JSON.stringify(quoted));
  const rejected=await exports.POST(new Request("https://fixture.test/api/public-booking/fixture/mixed-cart/checkout",{
   method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)
  }),{params:Promise.resolve({businessSlug:"fixture"})});
  assert.equal(rejected.status,400);assert.equal(bookingRpcPayloads.length,0);assert.equal(paymentRequests.length,0);
  return;
 }
 assert.equal(quoteResponse.status,200,JSON.stringify(quoted));
 assert.equal(quoted.quote.totalCents,expected.total);
 assert.equal(bookingRpcPayloads.length,0);assert.equal(paymentRequests.length,0);
 payload.identity=quoted.identity;payload.expiresAt=quoted.expiresAt;
 const staleRequest=new Request("https://fixture.test/api/public-booking/fixture/mixed-cart/checkout",{method:"POST",headers:{"content-type":"application/json",cookie:`servonas-mixed-checkout=${sessionId}`},body:JSON.stringify({...payload,identity:`${identity.slice(0,-1)}x`})});
 const staleResponse=await exports.POST(staleRequest,{params:Promise.resolve({businessSlug:"fixture"})});
 assert.equal(staleResponse.status,409);assert.equal(bookingRpcPayloads.length,0);assert.equal(paymentRequests.length,0);
 const request=new Request("https://fixture.test/api/public-booking/fixture/mixed-cart/checkout",{method:"POST",headers:{"content-type":"application/json",cookie:`servonas-mixed-checkout=${sessionId}`},body:JSON.stringify(payload)});
 const response=await exports.POST(request,{params:Promise.resolve({businessSlug:"fixture"})});
 const body=await response.json();assert.equal(response.status,200,JSON.stringify(body));
 if(configuredPercent===0){assert.equal(body.status,"finalized");assert.equal(paymentRequests.length,0);}else{assert.equal(body.url,"https://stripe.test/session");assert.equal(paymentRequests[0].bookingId,"booking-http-fixture");assert.equal(paymentRequests.length,1);}
 assert.ok(paymentRequests[0]?bookingRpcPayloads.length>0:bookingRpcPayloads.length>=2);
 const acceptedQuote=bookingRpcPayloads[0].params.p_quote as any;
 assert.equal(acceptedQuote.totalCents,expected.total);assert.equal(acceptedQuote.depositCents,expected.deposit);assert.equal(acceptedQuote.remainingBalanceCents,expected.balance);
 const setupLines=acceptedQuote.snapshot.lines.filter((line:any)=>line.id.startsWith("rental_setup_service:"));
 assert.equal(setupLines.filter((line:any)=>line.id==="rental_setup_service:minimum").length,selectedSetupProductIds.length===1?1:0);
 assert.deepEqual(setupLines.map((line:any)=>[line.id,line.discountCents]),selectedSetupProductIds.length===0?[]:selectedSetupProductIds.length===1?[["rental_setup_service:minimum",options.discount?30:0],[`rental_setup_service:product:${selectedSetupProductIds[0]}`,options.discount?120:0]]:[[`rental_setup_service:product:${table}`,isMixed&&options.discount?300:options.discount?120:0],[`rental_setup_service:product:${chair}`,isMixed&&options.discount?300:options.discount?120:0]]);
 if(options.taxLines)assert.deepEqual(acceptedQuote.snapshot.lines.filter((line:any)=>options.taxLines?.[line.id]!==undefined).map((line:any)=>[line.id,line.taxCents]),options.expectedTax?.lines??[[`package:${packageId}:${table}`,648],["rental_setup_service:minimum",22],[`rental_setup_service:product:${table}`,86]]);
 if(options.taxLines){
  const invoiceSubtotal=options.expectedTax?.subtotal??9450,invoiceTotal=options.expectedTax?.total??10206;
  const projected=rentalSetupInvoiceLines([{id:"visit",name_snapshot:"Rental",description_snapshot:null,quantity:1,unit_type_snapshot:"visit",unit_price_cents:invoiceSubtotal,line_total_cents:invoiceTotal}],{grand_total_cents:invoiceTotal,subtotal_cents:invoiceSubtotal,tax_total_cents:invoiceTotal-invoiceSubtotal},{total_cents:invoiceTotal,tax_snapshot:acceptedQuote.snapshot});
  if(options.expectedTax)assert.equal(projected.reduce((sum,line)=>sum+line.line_total_cents,0),invoiceTotal);else{assert.deepEqual(projected.filter((line:any)=>line.tax_provider_metadata?.serviceId==="rental_setup_service").map((line:any)=>[line.id,line.line_total_cents]),[[`rental_setup:${table}:0`,1166],["rental_setup:minimum",292]]);assert.equal(projected.reduce((sum,line)=>sum+line.line_total_cents,0),10206);}
 }
 if(previousGate===undefined)delete process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED;else process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED=previousGate;
 if(previousIds===undefined)delete process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS;else process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS=previousIds;
 if(previousCheckout===undefined)delete process.env.SETUP_SERVICE_CHECKOUT_ENABLED;else process.env.SETUP_SERVICE_CHECKOUT_ENABLED=previousCheckout;
}

test("checkout rejects mismatched and unverified synthetic addresses before reservation",async()=>{
 for(const addressCase of ["wrong_city","wrong_zip","wrong_street","invalid_place"] as const)
  await executeStandaloneHttpAcceptance({addressCase});
});

test("standalone package HTTP route accepts the signed quote and initializes payment",async()=>{
 await executeStandaloneHttpAcceptance();
});

test("Gilbert Seating for 24 tax and deposit reconcile on January 2 and February weekends",async()=>{
 for(const date of ["2027-01-02","2027-02-06","2027-02-13","2027-02-20","2027-02-27"]){
  await executeStandaloneHttpAcceptance({date,selectedSetupProductIds:[],
   taxLines:{[`package:${packageId}:${table}`]:300,[`package:${packageId}:${chair}`]:447},
   expected:{total:9747,deposit:4500,balance:5247},
   expectedTax:{subtotal:9000,total:9747,lines:[[`package:${packageId}:${table}`,300],[`package:${packageId}:${chair}`,447]]}});
 }
});

test("Birthday-style standalone package quote accepts canonical inflatable contents",async()=>{
 await executeStandaloneHttpAcceptance({selectedSetupProductIds:[],packageComponentCategory:"Inflatables",expected:{total:9000,deposit:4500,balance:4500}});
});

test("authoritative package HTTP checkout returns all four setup totals with setup excluded from deposit",async()=>{
 for(const scenario of [
  {selection:[],expected:{total:9000,deposit:4500,balance:4500}},
  {selection:[table],expected:{total:10500,deposit:4500,balance:6000}},
  {selection:[chair],expected:{total:10500,deposit:4500,balance:6000}},
  {selection:[table,chair],expected:{total:11400,deposit:4500,balance:6900}},
 ])await executeStandaloneHttpAcceptance({selectedSetupProductIds:scenario.selection,expected:scenario.expected});
});

test("discounted standalone package HTTP route preserves setup allocations",async()=>{
 await executeStandaloneHttpAcceptance({discount:true});
});

test("discounted table-only standalone HTTP route preserves minimum allocation",async()=>{
 await executeStandaloneHttpAcceptance({discount:true,selectedSetupProductIds:[table]});
});

test("discounted table-only standalone HTTP route preserves attributable tax",async()=>{
 await executeStandaloneHttpAcceptance({discount:true,selectedSetupProductIds:[table],taxLines:{[`package:${packageId}:${table}`]:648,[`rental_setup_service:product:${table}`]:86,"rental_setup_service:minimum":22}});
});

test("standalone HTTP route accepts required full payment",async()=>{
 await executeStandaloneHttpAcceptance({discount:true,selectedSetupProductIds:[table],depositPercent:100,taxLines:{[`package:${packageId}:${table}`]:648,[`rental_setup_service:product:${table}`]:86,"rental_setup_service:minimum":22}});
});

test("standalone HTTP route preserves the invoice-later obligation",async()=>{
 await executeStandaloneHttpAcceptance({discount:true,selectedSetupProductIds:[table],depositPercent:0,taxLines:{[`package:${packageId}:${table}`]:648,[`rental_setup_service:product:${table}`]:86,"rental_setup_service:minimum":22}});
});

test("mixed-cart HTTP route aggregates package and direct equipment once",async()=>{
 await executeStandaloneHttpAcceptance({
  selections:[{kind:"package",id:packageId,quantity:2},{kind:"rental",id:table,quantity:2},{kind:"rental",id:chair,quantity:12}],
  expected:{total:25200,deposit:9600,balance:15600},
 });
});

test("discounted mixed-cart HTTP route preserves product allocations",async()=>{
 await executeStandaloneHttpAcceptance({
  discount:true,
  selections:[{kind:"package",id:packageId,quantity:2},{kind:"rental",id:table,quantity:2},{kind:"rental",id:chair,quantity:12}],
  expected:{total:22680,deposit:8640,balance:14040},
 });
});

test("mixed-cart HTTP route preserves minimum adjustment and attributable tax",async()=>{
 const mixed=[{kind:"package",id:packageId,quantity:2},{kind:"rental",id:table,quantity:2},{kind:"rental",id:chair,quantity:12}];
 await executeStandaloneHttpAcceptance({discount:true,discountCents:2070,selectedSetupProductIds:[table],selections:mixed,setupPricesByCategory:{Tables:120,Chairs:50},setupMinimum:1500,expected:{total:20120,deposit:8640,balance:11480},taxLines:{[`package:${packageId}:${table}`]:1000,[`package:${packageId}:${chair}`]:200,[table]:82,[chair]:100,[`rental_setup_service:product:${table}`]:86,"rental_setup_service:minimum":22},expectedTax:{lines:[[table,82],[chair,100],[`package:${packageId}:${table}`,1000],[`package:${packageId}:${chair}`,200],["rental_setup_service:minimum",22],[`rental_setup_service:product:${table}`,86]],subtotal:18630,total:20120}});
});

test("mixed-cart HTTP route accepts required full payment",async()=>{
 const mixed=[{kind:"package",id:packageId,quantity:2},{kind:"rental",id:table,quantity:2},{kind:"rental",id:chair,quantity:12}];
 await executeStandaloneHttpAcceptance({discount:true,discountCents:2070,depositPercent:100,selectedSetupProductIds:[table],selections:mixed,setupPricesByCategory:{Tables:120,Chairs:50},setupMinimum:1500,expected:{total:20120,deposit:20120,balance:0},taxLines:{[`package:${packageId}:${table}`]:1000,[`package:${packageId}:${chair}`]:200,[table]:82,[chair]:100,[`rental_setup_service:product:${table}`]:86,"rental_setup_service:minimum":22},expectedTax:{lines:[[table,82],[chair,100],[`package:${packageId}:${table}`,1000],[`package:${packageId}:${chair}`,200],["rental_setup_service:minimum",22],[`rental_setup_service:product:${table}`,86]],subtotal:18630,total:20120}});
});

test("mixed-cart HTTP route preserves invoice-later obligations",async()=>{
 const mixed=[{kind:"package",id:packageId,quantity:2},{kind:"rental",id:table,quantity:2},{kind:"rental",id:chair,quantity:12}];
 await executeStandaloneHttpAcceptance({discount:true,discountCents:2070,depositPercent:0,selectedSetupProductIds:[table],selections:mixed,setupPricesByCategory:{Tables:120,Chairs:50},setupMinimum:1500,expected:{total:20120,deposit:0,balance:20120},taxLines:{[`package:${packageId}:${table}`]:1000,[`package:${packageId}:${chair}`]:200,[table]:82,[chair]:100,[`rental_setup_service:product:${table}`]:86,"rental_setup_service:minimum":22},expectedTax:{lines:[[table,82],[chair,100],[`package:${packageId}:${table}`,1000],[`package:${packageId}:${chair}`,200],["rental_setup_service:minimum",22],[`rental_setup_service:product:${table}`,86]],subtotal:18630,total:20120}});
});

test("Jira 171 HTTP checkout reaches the durable event for standalone and mixed invoice-later bookings",async(t)=>{
 const bin=process.env.JIRA171_PSQL,db=bin?null:new PGlite();
 t.after(async()=>{await db?.close();});
 if(db)for(const path of ["scripts/jira171_fixture.sql","supabase/migrations/20261217000300_jira171_booking_confirmation_events.sql"])
  await db.exec(readFileSync(new URL("../"+path,import.meta.url),"utf8"));
 const sql=async(statement:string):Promise<string>=>{
  if(bin)return execFileSync(bin,["-X","-qAt","-v","ON_ERROR_STOP=1","-c",statement],{encoding:"utf8"}).trim();
  return ((await db!.exec(statement)).at(-1)?.rows??[]).map((row:any)=>Object.values(row).join("|")).join("\n");
 };
 await sql(`insert into businesses(id,name,timezone) values('${tenant}','Checkout fixture','UTC')`);
 for(const [index,selections] of [
  [{kind:"package",id:packageId,quantity:1}],
  [{kind:"package",id:packageId,quantity:2},{kind:"rental",id:table,quantity:2},{kind:"rental",id:chair,quantity:12}],
 ].entries()){
  const booking="40000000-0000-4000-8000-00000000009"+index;
  const calls:string[]=[];
  await executeStandaloneHttpAcceptance({selections,depositPercent:0,
   expected:index===0?{total:11400,deposit:0,balance:11400}:{total:25200,deposit:0,balance:25200},
   rpcHandler:async(name,params)=>{
    calls.push(name);
    if(name==="accept_mixed_checkout_quote"){
     await sql(`insert into bookings(id,business_id,booking_number,status,total_cents) values('${booking}','${tenant}',99,'pending_payment',${params.p_quote.totalCents})`);
     return {data:{status:"invoice_later",booking_id:booking,quote_fingerprint:"fixture"},error:null};
    }
    if(name==="register_booking_confirmation_origin"){
     await sql(`select register_booking_confirmation_origin('${tenant}','${booking}','customer',null)`);
     return {data:null,error:null};
    }
    if(name==="finalize_mixed_checkout_with_confirmation_event"){
     await sql(`select finalize_mixed_checkout_with_confirmation_event('${tenant}','${booking}','fixture',null)`);
     return {data:"finalized",error:null};
    }
    throw Error(name);
   }
  });
  assert.deepEqual(calls,["accept_mixed_checkout_quote","register_booking_confirmation_origin","finalize_mixed_checkout_with_confirmation_event"]);
  assert.equal(await sql(`select count(*) from booking_confirmation_events where business_id='${tenant}' and booking_id='${booking}' and source='customer' and actor_user_id is null and state='suppressed'`),"1");
 }
});
