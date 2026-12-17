import * as checkoutSummary from '../lib/checkoutOrderSummary.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {calculateBookingTax} from '../lib/bookingTax.ts';
import * as holiday from '../lib/thanksgivingRentalOffer.ts';
import * as pricing from '../lib/rentalPricing.ts';
import * as deliveryRules from '../lib/rentalDeliveryRules.ts';
import * as setupService from '../lib/rentalSetupService.ts';
import {attachSetupFinancialSnapshot} from '../lib/financial/setupCheckoutAdapter.ts';
import * as stripeTaxCodes from '../lib/stripeTaxCodes.ts';
import * as quoteTokens from '../lib/checkoutQuoteToken.ts';
import {bindTenantTaxLifecycle} from '../lib/taxLifecycle/accepted.ts';

// Execute the real route, replacing only I/O and unrelated rental pricing dependencies.

function checkoutFixture({bridge, payLater=false,providerFailure=false,inactiveTax=false,persistenceFailure=false,orderWidePromo=false,customerAddon=false,christmas=false,setup=false}:any={}){
 const diagnosticCalls:unknown[][]=[];
 const deliveryCalls:string[]=[];
 const rpcPayloads:Array<{name:string;args:any}>=[];
 const writes:Array<{table:string;value:Record<string,any>}>=[],payments:any[]=[],rpcCalls:string[]=[],providerLines:any[]=[];
 const rows:Record<string,any>={booking_settings:{business_id:'tenant',rental_deposit_percent:50,timezone:'America/Phoenix'},businesses:{id:'tenant',name:'Tenant',slug:'tenant'},business_website_settings:null,delivery_fee_settings:{enabled:true,delivery_taxable:false},booking_availability:[{start_time:'00:00',end_time:'23:59'}],booking_blackouts:[],business_payment_accounts:{provider_account_id:'acct_tenant'},inventory_items:[{id:'rental',business_id:'tenant',name:'Tables',category:'Tables',daily_price_cents:setup?9000:18500,stock_quantity:1,is_taxable:true}],inventory_item_booking_options:[],rental_setup_service_settings:setup?{enabled:true,service_name:'Setup and teardown',service_description:null,minimum_charge_cents:1500,prices_by_category:{Tables:2400},product_overrides:{},taxable:true,tax_code:null}:null,job_addon_catalog:customerAddon?[{id:'addon',business_id:'tenant',name:'Catalog add-on',description:null,default_unit_price_cents:15000,is_taxable:true,tax_code:null,max_customer_quantity:1,inventory_item_id:null,compatibility_required:false,customer_visible:true,visibility:'public_future'}]:[],job_addon_applicable_inventory_items:[],job_addon_compatible_inventory_items:[],business_billing_settings:{tax_enabled:true,tax_calculation_method:'automatic',tax_display_mode:'exclusive',default_tax_rate_basis_points:620,default_invoice_item_taxable:true,default_stripe_tax_code:'txcd_99999999',default_addon_stripe_tax_code:'txcd_99999999',default_service_stripe_tax_code:'txcd_10000000',default_delivery_stripe_tax_code:'txcd_10000000'},customers:{id:'customer',tax_exempt:false},bookings:{customer_id:'customer'},booking_items:[{id:'line',inventory_item_id:'rental',unit_price_cents:setup?9000:18500,date_pricing_snapshot:{dateAdjustedBasePriceCents:setup?9000:18500,originalBasePriceCents:setup?9000:18500}}]};
 const db={from(table:string){let value:Record<string,any>|undefined;const query:any={};for(const method of ['select','eq','ilike','in','match','lt','gt','limit','order','maybeSingle','single'])query[method]=()=>query;query.update=(v:Record<string,any>)=>{value=v;return query;};query.then=(resolve:(r:unknown)=>unknown)=>{if(value)writes.push({table,value});return Promise.resolve(value&&bridge?bridge.write(table,value):null).then(()=>resolve({data:value?null:rows[table],error:persistenceFailure&&value?.tax_snapshot&&table==='bookings'?{message:'write failed'}:null}));};return query;},async rpc(name:string,args:any){rpcCalls.push(name);rpcPayloads.push({name,args});if(bridge)return bridge.rpc(name,args);return {data:name==='create_public_booking_quantities_timed'||name==='create_public_booking_with_customer_addons'?{booking_id:'new-booking',booking_number:123}:null,error:null};}};
 if(bridge&&!christmas){rows.businesses.id=rows.booking_settings.business_id=rows.inventory_items[0].business_id=bridge.business;}
 if(christmas){
  rows.businesses.id=rows.booking_settings.business_id=rows.inventory_items[0].business_id=holiday.COPPER_STATE_BOUNCE_BUSINESS_ID;
  rows.booking_settings.allow_multi_day_rentals=true;
  rows.inventory_items[0].name="Bounce house";
  Object.assign(rows.booking_items[0],{unit_price_cents:18500,date_pricing_snapshot:{dateAdjustedBasePriceCents:18500,originalBasePriceCents:18500,christmasExtraDays:0}});
 }

 const noop=async()=>({ok:true});
 const modules:Record<string,unknown>={
  '@/lib/bookingPush/schedule':{scheduleBookingPush:()=>bridge?.schedule()},
  '@/lib/checkoutOrderSummary':checkoutSummary,
  '@/lib/taxLifecycle/accepted':{bindTenantTaxLifecycle,loadTenantTaxEligibility:async()=>null},
  '@/lib/checkoutTaxNotification':{notifyCheckoutTaxReview:async()=>null},
  'next/server':{NextResponse:{json:(value:unknown,init?:ResponseInit)=>Response.json(value,init)}},
  stripe:class{checkout={sessions:{create:async(body:unknown,options:unknown)=>{payments.push({body,options});return {id:'cs_test',url:'https://checkout.stripe.com/test'};}}};},
  '@/lib/thanksgivingRentalOffer':holiday,
  '@/lib/themedBannerEligibility':{loadBannerMatches:async()=>[]},
  '@/lib/electricalConfiguration':{loadElectricalSnapshot:async()=>({state:'unknown',items:[]}),saveBookingElectricalSnapshot:async()=>undefined},
  '@/lib/rentalDeliveryRules':deliveryRules,
  '@/lib/rentalSetupService':setupService,
  '@/lib/setupCheckoutGate':{setupServiceCheckoutEnabledForBusiness:()=>setup,setupServicePerProductSelectionEnabledForBusiness:()=>setup},
  '@/app/api/public-booking/[businessSlug]/mixed-cart/checkout/route':{},
  '@/lib/rentalPower':{rentalPowerRequirement:()=>({hasUnconfiguredItems:false,totalOutlets:0,instructions:[]})},
  '@/lib/rentalPaymentPolicy':{rentalPublicPaymentPolicy:()=>({depositPercent:payLater?0:50,requiresOnlineDeposit:!payLater,onlinePaymentsReady:!payLater}),rentalPaymentModeFromDepositPercent:(percent:number)=>percent===0?{kind:'invoice_later'}:percent===100?{kind:'full_payment'}:{kind:'percentage_deposit',percent}},
  '@/lib/pricing/persistPaymentAllocation':{persistPaymentAllocation:async()=>null,associatePaymentAllocationCheckout:noop},
  '@/lib/pricing/platformFeeEngine':{preparePlatformFee:async()=>null},
  '@/lib/bookingTax':{calculateBookingTax},
  '@/lib/checkoutObservability':{checkoutAttemptId:()=> 'test-attempt',logCheckoutStage:()=>undefined},
  '@/lib/stripeTaxCodes':stripeTaxCodes,
  '@/lib/bookingTaxDiagnostics':{bookingTaxLineDiagnostics:()=>[]},
  '@/lib/bookingTaxProvider':{logInactiveBookingTaxSettings:async(...args:unknown[])=>{diagnosticCalls.push(args);},bookingTaxProvider:()=>async(lines:any[])=>{providerLines.push(lines);if(providerFailure)throw Object.assign(Error('offline'),{code:inactiveTax?'stripe_tax_inactive':'other'});return {calculationId:'calc_test',lines:lines.map(line=>({id:line.id,taxCents:setup||christmas?0:Math.round(line.amountCents*.08)}))};}},
  '@/lib/supabaseAdmin':{getSupabaseAdmin:()=>db},
  '@/lib/stripeConnect':{stripePaymentsReady:()=>!payLater},
  '@/lib/googleAddress':{verifyGooglePlace:async()=>({streetAddress:'123 Main',city:'Mesa',postalCode:'85201',state:'AZ',country:'US'})},
  '@/lib/cancellationPolicy':{cancellationPolicyError:()=>null},
  '@/lib/rentalPolicies':{DEFAULT_WEATHER_POLICY:'weather',DEFAULT_RENTAL_WAIVER_POLICY:'waiver'},

  '@/lib/rentalDatePricing':{resolveRentalDatePrice:async(_db:unknown,{rentalDate}: {rentalDate:string})=>rentalDate==="2026-12-25"&&!christmas?{dateAdjustedBasePriceCents:28000,originalBasePriceCents:18500,appliedDateRuleId:"christmas",rentalDate}:{dateAdjustedBasePriceCents:setup?9000:18500,originalBasePriceCents:setup?9000:18500,rentalDate}},
  '@/lib/rentalPricing':pricing,
  '@/lib/rentalOperators':{operatorCharge:()=>({chargeCents:0,selected:false})},
  '@/lib/discounts':{validateRentalPromo:async()=>({ok:true,discountCents:5000,code:'SAVE',snapshot:{appliesTo:orderWidePromo?'order':'selected_items'}})},
  '@/lib/deliveryQuote':{quoteBusinessDelivery:async()=>{deliveryCalls.push("persist");return {eligible:true,feeCents:setup||christmas?0:10000,taxCents:0,snapshot:{rule:{taxable:false}}};},quoteBusinessDeliveryReadOnly:async()=>{deliveryCalls.push("read");return {eligible:true,feeCents:setup||christmas?0:10000,taxCents:0,snapshot:{rule:{taxable:false}}};},deliveryQuoteMessage:()=>''},
  '@/lib/checkoutQuoteToken':quoteTokens,

  '@/lib/bookingTime':{zonedDateTimeToUtc:(date:string,time:string)=>new Date(`${date}T${time}:00Z`)},
  '@/lib/bookingFunnel':{ensureCheckoutAttributionSession:async()=>null,recordBookingFunnelEvent:noop,snapshotBookingAttribution:noop,validSessionId:()=>false},
  '@/lib/rentalBookingJob':{ensureRentalBookingJob:async()=>null},
  '@/lib/communications/rentalBookingEmailService':{sendRentalBookingConfirmationEmail:noop,sendRentalBookingBusinessNotification:noop},
  '@/lib/communications/rentalBookingConfirmationSms':{sendRentalBookingConfirmationSms:noop},
  '@/lib/smsConsent':{webBookingSmsConsentDisclosure:()=>'',WEB_BOOKING_SMS_CONSENT_VERSION:'test'},
  '@/lib/tenantCheckoutOrigin':{resolveTenantCheckoutReturnOrigin:()=>({origin:'https://example.com',usesTenantDomain:false})},
  '@/lib/rentalBundleResolver':{resolveRentalBundle:()=>{throw Error('not used by standalone fixture');},allocateBundleRevenue:()=>[]},
  '@/lib/customerAddonEligibility':{eligibleCustomerAddons:async()=>customerAddon?rows.job_addon_catalog:[]},
  '@/lib/customerCatalogAddonFeature':{customerCatalogAddonsUiEnabled:()=>true},
  '@/lib/financial/setupCheckoutAdapter':{attachSetupFinancialSnapshot},
 };
 const exports:any={};const code=ts.transpileModule(readFileSync(new URL('../app/api/checkout/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
 runInNewContext(code,{exports,Buffer,require:(name:string)=>{if(!(name in modules))throw Error(`Unexpected dependency ${name}`);return modules[name];},process:{env:{CHECKOUT_IDENTITY_SECRET:'test-secret-'.repeat(4),STRIPE_SECRET_KEY:'test',GOOGLE_MAPS_API_KEY:'test',NEXT_PUBLIC_GOOGLE_MAPS_API_KEY:'test',SETUP_SERVICE_CHECKOUT_ENABLED:setup?'true':'false'}},console});
 const body={businessSlug:'tenant',items:[{inventoryItemId:'rental',quantity:1}],rentalDate:'2026-10-03',rentalEndDate:'2026-10-03',firstName:'Test',lastName:'Customer',email:'test@example.com',phone:'123',address:'123 Main',city:'Mesa',zipCode:'85201',startTime:'09:00',endTime:'17:00',agreementAccepted:true,depositAccepted:true,finalPaymentAccepted:true,weatherPolicyText:'weather',rentalWaiverPolicyText:'waiver',promoCode:'SAVE',googlePlaceId:'place'};

 const rawPost=(extra={})=>exports.POST(new Request('https://example.com/api/checkout',{method:'POST',body:JSON.stringify({...body,...extra})})) as Promise<Response>;
 const post=async(extra:Record<string,unknown>={})=>{
  if(extra.action===undefined&&extra.acceptedTotalCents!==undefined){
   const response=await rawPost({...extra,action:"quote"});
   if(!response.ok)return response;
   const quote=await response.json();
   return rawPost({...extra,action:"submit",quoteToken:quote.quoteToken});
  }
  return rawPost(extra);
 };
 return {post,rawPost,writes,payments,rpcCalls,rpcPayloads,providerLines,diagnosticCalls,deliveryCalls};

}

import {PGlite} from "@electric-sql/pglite";
import {execFileSync} from "node:child_process";
test("Jira 171 actual individual and seasonal rental checkout confirms once after pricing and inventory",async(t)=>{
 const bin=process.env.JIRA171_PSQL,embedded=bin?null:new PGlite();
 t.after(async()=>{await embedded?.close();});
 if(embedded)for(const path of ["scripts/jira171_fixture.sql","supabase/migrations/20261217000300_jira171_booking_confirmation_events.sql"])
  await embedded.exec(readFileSync(new URL("../"+path,import.meta.url),"utf8"));
 const sql=async(s:string):Promise<string>=>{
  if(bin)return execFileSync(bin,["-X","-qAt","-v","ON_ERROR_STOP=1","-c",s],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  const result=await embedded!.exec(s);
  return (result.at(-1)?.rows??[]).map((r:any)=>Object.values(r).map(v=>typeof v==="object"?JSON.stringify(v):String(v)).join("|")).join("\n");
 };
 const business=holiday.COPPER_STATE_BOUNCE_BUSINESS_ID,customer="20000000-0000-4000-8000-000000000191",
  inventory="30000000-0000-4000-8000-000000000191";
 await sql(`insert into businesses values('${business}','Rental fixture','UTC');
 insert into customers values('${customer}','${business}','Test','Customer');
 insert into inventory_items values('${inventory}','${business}','Tables');`);
 for(const [index,seasonal] of [false,true].entries()){
  const booking="40000000-0000-4000-8000-00000000019"+index;
  const scheduled:Promise<string>[]=[];
  const bridge:any={business,schedule:()=>scheduled.push(sql(`select count(*) from booking_confirmation_events where booking_id='${booking}'`)),
   write:async(table:string,value:any)=>{
    if(table==="bookings"&&value.total_cents!==undefined)await sql(`update bookings set total_cents=${Number(value.total_cents)},deposit_cents=${Number(value.deposit_cents)},balance_due_cents=${Number(value.balance_due_cents)} where id='${booking}'`);
   },
   rpc:async(name:string,p:any)=>{
    if(name==="create_public_booking_quantities_timed"){
     const date=p.p_rental_date;
     assert.equal(p.p_rental_end_date,seasonal?"2026-11-27":"2026-10-03");
     assert.deepEqual(JSON.parse(JSON.stringify(p.p_items)),[{inventoryItemId:"rental",quantity:1}]);
     await sql(`insert into bookings(id,business_id,customer_id,booking_number,status,total_cents) values('${booking}','${business}','${customer}',191,'pending_payment',0);
      insert into booking_items(id,booking_id,inventory_item_id,rental_date,item_name_snapshot,quantity,status) values(gen_random_uuid(),'${booking}','${inventory}','${date}','Tables',1,'pending_payment');`);
     return {data:{booking_id:booking,booking_number:191},error:null};
    }
    if(name==="register_booking_confirmation_origin"){
     await sql(`select register_booking_confirmation_origin('${business}','${booking}','customer',null)`);
    }else if(name==="confirm_legacy_rental_booking"){
     await sql(`select * from confirm_legacy_rental_booking('${business}','${booking}','{"deposit_cents":0,"amount_paid_cents":0,"balance_due_cents":${p.p_patch.balance_due_cents}}')`);
    }
    return {data:null,error:null};
   }};
  const f=checkoutFixture({bridge,payLater:true,christmas:seasonal});
  const extra=seasonal?{offer:"thanksgiving",rentalDate:"2026-11-25",rentalEndDate:"2026-11-27",promoCode:""}:{promoCode:""};
  const review=await (await f.post({...extra,action:"quote"})).json();assert.ok(review.quoteToken,JSON.stringify(review));
  assert.equal(review.subtotalCents,18500);
  const response=await f.post({...extra,acceptedTotalCents:review.totalCents,acceptedDepositCents:0});
  assert.equal(response.status,200,JSON.stringify(await response.clone().json()));
  assert.equal(await sql(`select count(*) from booking_confirmation_events where booking_id='${booking}' and source='customer' and (snapshot->>'totalCents')::bigint=${review.totalCents}`),"1");
  assert.equal(await sql(`select min(rental_date)::text from booking_items where booking_id='${booking}'`),seasonal?"2026-11-25":"2026-10-03");
  assert.equal(await sql(`select snapshot->>'eventDate' from booking_confirmation_events where booking_id='${booking}'`),seasonal?"2026-11-25":"2026-10-03");
  assert.deepEqual(await Promise.all(scheduled),["1"]);
  assert.equal(f.payments.length,0);
 }
});
