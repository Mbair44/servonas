import {verifyCheckoutDeliveryAddress} from "../lib/checkoutDeliveryAddress";
import * as deliveryPricing from "../lib/rentalDeliveryPricing";
import test from 'node:test';
import * as orderSummary from '../lib/checkoutOrderSummary.ts';
import {CheckoutTiming} from '../lib/checkoutTiming.ts';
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

function checkoutFixture({payLater=false,providerFailure=false,inactiveTax=false,persistenceFailure=false,orderWidePromo=false,customerAddon=false,christmas=false,setup=false,deliveryRule=null as any,deliveryMiles=15}={}){
 const diagnosticCalls:unknown[][]=[];
 const deliveryCalls:string[]=[];
 const rpcPayloads:Array<{name:string;args:any}>=[];
 const writes:Array<{table:string;value:Record<string,any>}>=[],payments:any[]=[],rpcCalls:string[]=[],providerLines:any[]=[];
 const rows:Record<string,any>={booking_settings:{business_id:'tenant',rental_deposit_percent:50,timezone:'America/Phoenix'},businesses:{id:'tenant',name:'Tenant',slug:'tenant'},business_website_settings:null,delivery_fee_settings:{enabled:true,delivery_taxable:false},rental_delivery_rules:deliveryRule?[deliveryRule]:[],booking_availability:[{start_time:'00:00',end_time:'23:59'}],booking_blackouts:[],business_payment_accounts:{provider_account_id:'acct_tenant'},inventory_items:[{id:'rental',business_id:'tenant',name:'Tables',category:'Tables',daily_price_cents:setup?9000:18500,stock_quantity:1,is_taxable:true}],inventory_item_booking_options:[],rental_setup_service_settings:setup?{enabled:true,service_name:'Setup and teardown',service_description:null,minimum_charge_cents:1500,prices_by_category:{Tables:2400},product_overrides:{},taxable:true,tax_code:null}:null,job_addon_catalog:customerAddon?[{id:'addon',business_id:'tenant',name:'Catalog add-on',description:null,default_unit_price_cents:15000,is_taxable:true,tax_code:null,max_customer_quantity:1,inventory_item_id:null,compatibility_required:false,customer_visible:true,visibility:'public_future'}]:[],job_addon_applicable_inventory_items:[],job_addon_compatible_inventory_items:[],business_billing_settings:{tax_enabled:true,tax_calculation_method:'automatic',tax_display_mode:'exclusive',default_tax_rate_basis_points:620,default_invoice_item_taxable:true,default_stripe_tax_code:'txcd_99999999',default_addon_stripe_tax_code:'txcd_99999999',default_service_stripe_tax_code:'txcd_10000000',default_delivery_stripe_tax_code:'txcd_10000000'},customers:{id:'customer',tax_exempt:false},bookings:{customer_id:'customer'},booking_items:[{id:'line',inventory_item_id:'rental',unit_price_cents:setup?9000:18500,date_pricing_snapshot:{dateAdjustedBasePriceCents:setup?9000:18500,originalBasePriceCents:setup?9000:18500}}]};
 const db={from(table:string){let value:Record<string,any>|undefined;const query:any={};for(const method of ['select','eq','ilike','in','match','lt','gt','limit','order','maybeSingle','single'])query[method]=()=>query;query.update=(v:Record<string,any>)=>{value=v;return query;};query.then=(resolve:(r:unknown)=>unknown)=>{if(value)writes.push({table,value});return Promise.resolve(resolve({data:value?null:rows[table],error:persistenceFailure&&value?.tax_snapshot&&table==='bookings'?{message:'write failed'}:null}));};return query;},async rpc(name:string,args:any){rpcCalls.push(name);rpcPayloads.push({name,args});return {data:name==='create_public_booking_quantities_timed'||name==='create_public_booking_with_customer_addons'?{booking_id:'new-booking',booking_number:123}:null,error:null};}};
 if(christmas){
  rows.businesses.id=rows.booking_settings.business_id=rows.inventory_items[0].business_id=holiday.COPPER_STATE_BOUNCE_BUSINESS_ID;
  rows.booking_settings.allow_multi_day_rentals=true;
  rows.inventory_items[0].name="Bounce house";
  Object.assign(rows.booking_items[0],{unit_price_cents:18500,date_pricing_snapshot:{dateAdjustedBasePriceCents:18500,originalBasePriceCents:18500,christmasExtraDays:0}});
 }

 const noop=async()=>({ok:true});
 const modules:Record<string,unknown>={
  '@/lib/website-builder/booking-server':{verifyLiveWebsiteBooking:async()=>false},
  '@/lib/checkoutGooglePlace':{verifyCheckoutPlace:async()=>({streetAddress:'123 Main',city:'Mesa',postalCode:'85201',state:'AZ',country:'US'})},
  '@/lib/checkoutOrderSummary':orderSummary,
  '@/lib/checkoutTiming':{CheckoutTiming},
  '@/lib/bookingPush/schedule':{scheduleBookingPush:noop},
  '@/lib/taxLifecycle/accepted':{bindTenantTaxLifecycle,loadTenantTaxEligibility:async()=>null},
  '@/lib/checkoutTaxNotification':{notifyCheckoutTaxReview:async()=>null},
  'next/server':{NextResponse:{json:(value:unknown,init?:ResponseInit)=>Response.json(value,init)}},
  stripe:class{checkout={sessions:{create:async(body:unknown,options:unknown)=>{payments.push({body,options});return {id:'cs_test',url:'https://checkout.stripe.com/test'};}}};},
  '@/lib/thanksgivingRentalOffer':{...holiday,
   assertPublicRentalPeriod:(input:Parameters<typeof holiday.assertPublicRentalPeriod>[0])=>holiday.assertPublicRentalPeriod({...input,now:new Date('2026-12-22T12:00:00Z')}),
   rentalOfferPricingContext:(input:Parameters<typeof holiday.rentalOfferPricingContext>[0])=>holiday.rentalOfferPricingContext({...input,now:new Date('2026-12-22T12:00:00Z')})},
  '@/lib/themedBannerEligibility':{loadBannerMatches:async()=>[]},
  '@/lib/electricalConfiguration':{loadElectricalSnapshot:async()=>({state:'unknown',items:[]}),saveBookingElectricalSnapshot:async()=>undefined},
  '@/lib/rentalDeliveryRules':deliveryRules,
  '@/lib/rentalDeliveryPricing':deliveryPricing,
  '@/lib/checkoutDeliveryAddress':{verifyCheckoutDeliveryAddress:(business:string,entered:any,place:unknown)=>
   verifyCheckoutDeliveryAddress(business,entered,place,{verifyPlace:async()=>({streetAddress:'123 Main',city:'Mesa',postalCode:'85201',state:'AZ',country:'US',unit:'',formattedAddress:'123 Main',latitude:33,longitude:-112})})},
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
  '@/lib/deliveryQuote':{quoteBusinessDelivery:async()=>{deliveryCalls.push("persist");return {enabled:true,eligible:true,distanceMiles:deliveryMiles,zoneBoundariesMiles:[20,30,40,50,75],feeCents:setup||christmas?0:10000,taxCents:0,snapshot:{rule:{taxable:false}}};},quoteBusinessDeliveryReadOnly:async()=>{deliveryCalls.push("read");return {enabled:true,eligible:true,distanceMiles:deliveryMiles,zoneBoundariesMiles:[20,30,40,50,75],feeCents:setup||christmas?0:10000,taxCents:0,snapshot:{rule:{taxable:false}}};},deliveryQuoteMessage:()=>''},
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
  if(extra.action===undefined)return rawPost({...extra,action:"quote"});
  return rawPost(extra);
 };
 return {post,rawPost,writes,payments,rpcCalls,rpcPayloads,providerLines,diagnosticCalls,deliveryCalls};

}

test("automatic quote is read only and signed submission rejects changed inputs before reservation",async()=>{
 const f=checkoutFixture();
 const response=await f.post({action:"quote",agreementAccepted:false,depositAccepted:false,finalPaymentAccepted:false});
 assert.equal(response.status,200);
 const quote=await response.json();
 assert.ok(quote.quoteToken);assert.ok(quote.expiresAt>Date.now());
 assert.equal(f.rpcCalls.length,0);assert.equal(f.writes.length,0);assert.equal(f.payments.length,0);
 assert.deepEqual(f.deliveryCalls,["read"]);
 const changed=await f.post({action:"submit",quoteToken:quote.quoteToken,acceptedTotalCents:quote.totalCents,acceptedDepositCents:quote.depositCents,items:[{inventoryItemId:"rental",quantity:2}]});
 assert.notEqual(changed.status,200);assert.equal(f.rpcCalls.length,0);assert.equal(f.payments.length,0);
 const accepted=await f.post({action:"submit",quoteToken:quote.quoteToken,acceptedTotalCents:quote.totalCents,acceptedDepositCents:quote.depositCents});
 assert.equal(accepted.status,200);assert.equal(f.payments.length,1);
 assert.equal(f.deliveryCalls.at(-1),"persist");
});

test("automatic submission without a valid quote cannot reserve or charge",async()=>{
 const f=checkoutFixture();
 const response=await f.post({action:"submit",quoteToken:"invalid",acceptedTotalCents:24580,acceptedDepositCents:11750});
 assert.equal(response.status,409);assert.equal(f.rpcCalls.length,0);assert.equal(f.payments.length,0);
 const legacy=await f.rawPost({acceptedTotalCents:24580,acceptedDepositCents:11750});
 assert.equal(legacy.status,409);assert.equal(f.rpcCalls.length,0);assert.equal(f.payments.length,0);
});
test('Christmas checkout rejects extended dates',async()=>{const f=checkoutFixture({christmas:true});const response=await f.post({offer:'christmas',rentalDate:'2026-12-22',rentalEndDate:'2026-12-27',promoCode:''});assert.equal(response.status,400);assert.equal(f.rpcCalls.length,0);assert.equal(f.payments.length,0);});
test('real checkout reviews first, then persists tax and charges precisely the reviewed deposit',async()=>{
 const f=checkoutFixture();const review=await (await f.post()).json();assert.equal(review.totalCents,24580);assert.equal(review.depositCents,11750);assert.equal(f.writes.length,0);assert.equal(f.rpcCalls.length,0);assert.equal(f.payments.length,0);
 const result=await f.post({acceptedTotalCents:review.totalCents,acceptedDepositCents:review.depositCents});assert.equal(result.status,200);
 const saved=f.writes.find(row=>row.table==='bookings'&&row.value.tax_snapshot)!.value;
 assert.equal(f.diagnosticCalls.length,0);assert.equal(saved.tax_cents,1080);assert.equal(saved.total_cents,24580);assert.equal(saved.taxable_subtotal_cents,13500);assert.equal(saved.deposit_cents,11750);assert.equal(saved.balance_due_cents,12830);
 assert.equal(f.payments[0].body.line_items[0].price_data.unit_amount,saved.deposit_cents);assert.equal(f.payments[0].body.metadata.total_cents,String(saved.total_cents));assert.equal(f.payments[0].options.stripeAccount,'acct_tenant');
 assert.equal(f.providerLines[0][0].amountCents,13500);assert.equal(f.providerLines[0].length,1);
});
test('order-wide promo discounts the authoritative delivery fee before tax and payment',async()=>{const f=checkoutFixture({orderWidePromo:true});const review=await (await f.post()).json();assert.equal(review.totalCents,24720);assert.equal(review.depositCents,11750);assert.deepEqual(f.providerLines[0].map((line:any)=>[line.id,line.amountCents]),[['rental',15254]]);const result=await f.post({acceptedTotalCents:review.totalCents,acceptedDepositCents:review.depositCents});assert.equal(result.status,200);const saved=f.writes.find(row=>row.table==='bookings'&&row.value.tax_snapshot)!.value;assert.equal(saved.discount_cents,5000);assert.equal(saved.total_cents,24720);assert.equal(saved.tax_snapshot.lines.find((line:any)=>line.id==='delivery').discountCents,1754);assert.equal(f.payments[0].body.line_items[0].price_data.unit_amount,11750);});
test('real invoice-later checkout stores full tax-inclusive balance without a Stripe payment',async()=>{const f=checkoutFixture({payLater:true});const review=await (await f.post()).json();assert.equal(review.depositCents,0);const result=await (await f.post({acceptedTotalCents:review.totalCents,acceptedDepositCents:0})).json();assert.equal(result.paymentMode,'invoice_later');assert.equal(f.payments.length,0);const confirmed=f.rpcPayloads.find(row=>row.name==='confirm_legacy_rental_booking')!.args.p_patch;assert.equal(confirmed.balance_due_cents,24580);assert.equal(confirmed.amount_paid_cents,0);});
test('tax provider outage blocks reservation and payment',async()=>{
 const f=checkoutFixture({providerFailure:true});
 assert.equal((await f.post({acceptedTotalCents:23500,acceptedDepositCents:11750})).status,503);
 assert.equal(f.rpcCalls.length,0);assert.equal(f.writes.length,0);assert.equal(f.payments.length,0);
});
test('tax snapshot persistence failure expires the new hold before payment',async()=>{const f=checkoutFixture({persistenceFailure:true});assert.equal((await f.post({acceptedTotalCents:24580,acceptedDepositCents:11750})).status,500);assert.equal(f.payments.length,0);assert.ok(f.writes.some(row=>row.table==='bookings'&&row.value.status==='expired'));});
test('stale accepted total is reviewed again without creating a booking',async()=>{const f=checkoutFixture();const response=await (await f.post({acceptedTotalCents:23500,acceptedDepositCents:11750})).json();assert.equal(response.requiresPriceReview,true);assert.equal(f.rpcCalls.length,0);});

test('inactive automatic tax reports the account diagnostic and blocks checkout',async()=>{
 const f=checkoutFixture({providerFailure:true,inactiveTax:true});
 assert.equal((await f.post({acceptedTotalCents:23500,acceptedDepositCents:11750})).status,503);
 assert.deepEqual(f.diagnosticCalls,[['tenant','acct_tenant']]);
 assert.equal(f.rpcCalls.length,0);assert.equal(f.payments.length,0);
});

test('catalog add-ons are revalidated, excluded from rental promotions, and included in the reviewed Stripe deposit',async()=>{
 const f=checkoutFixture({customerAddon:true});
 const review=await (await f.post({customerCatalogAddons:[{catalogId:'addon',quantity:1}]})).json();
 assert.equal(review.customerAddonQuoted,true);assert.equal(review.totalCents,40780);assert.equal(review.depositCents,19250);
 assert.deepEqual(f.providerLines[0].map((line:any)=>[line.id,line.amountCents]),[['rental',13500],['customer_addon:addon',15000]]);
 const result=await f.post({customerCatalogAddons:[{catalogId:'addon',quantity:1}],customerAddonRequestKey:'123e4567-e89b-42d3-a456-426614174000',acceptedTotalCents:review.totalCents,acceptedDepositCents:review.depositCents});
 assert.equal(result.status,200);assert.ok(f.rpcCalls.includes('create_public_booking_with_customer_addons'));assert.equal(f.payments[0].body.line_items[0].price_data.unit_amount,19250);
});
test('catalog add-ons fail closed when server eligibility changes',async()=>{
 const f=checkoutFixture();const response=await f.post({customerCatalogAddons:[{catalogId:'addon',quantity:1}]});assert.equal(response.status,409);assert.equal(f.rpcCalls.length,0);
});

test('gated direct checkout executes setup pricing, persistence, invoice allocations and payment initialization',async()=>{
 const f=checkoutFixture({setup:true});
 const reviewResponse=await f.post({setupSelected:true,setupProductIds:['rental'],promoCode:''});
 const review=await reviewResponse.json();
 assert.equal(reviewResponse.status,200,JSON.stringify(review));
 assert.equal(review.totalCents,11400);
 assert.equal(review.depositCents,4500);
 assert.equal(review.remainingBalanceCents,6900);
 const result=await f.post({setupSelected:true,setupProductIds:['rental'],promoCode:'',acceptedTotalCents:11400,acceptedDepositCents:4500});
 assert.equal(result.status,200,JSON.stringify(await result.json()));
 const saved=f.writes.find(row=>row.table==='bookings'&&row.value.tax_snapshot)!.value;
 const setupSnapshot=saved.tax_snapshot.setupService;
 assert.equal(setupSnapshot.feeCents,2400);
 assert.deepEqual(setupSnapshot.invoiceLineAllocations.map((line:any)=>[line.id,line.grossCents,line.netCents]),[['rental_setup:rental:0',2400,2400]]);
 assert.equal(saved.total_cents,11400);
 assert.equal(saved.balance_due_cents,6900);
 assert.equal(f.payments[0].body.line_items[0].price_data.unit_amount,4500);
 assert.equal(f.payments[0].body.metadata.total_cents,'11400');
});

test('Christmas White Castle checkout holds Dec 23–26 and opens Stripe for the $92.50 deposit',async()=>{
 const f=checkoutFixture({christmas:true});
 const request={offer:'christmas',rentalDate:'2026-12-23',rentalEndDate:'2026-12-26',promoCode:''};
 const review=await (await f.post(request)).json();
 assert.equal(review.totalCents,18500);assert.equal(review.depositCents,9250);
 const response=await f.post({...request,acceptedTotalCents:18500,acceptedDepositCents:9250});
 assert.equal(response.status,200,JSON.stringify(await response.json()));
 const allocation=f.rpcPayloads.find(call=>call.name==='create_public_booking_quantities_timed');
 assert.equal(allocation?.args?.p_rental_date,'2026-12-23');
 assert.equal(allocation?.args?.p_rental_end_date,'2026-12-26');
 assert.equal(allocation?.args?.p_items?.[0]?.rentalOffer,'christmas');
 assert.equal(f.payments[0].body.line_items[0].price_data.unit_amount,9250);
 assert.equal(f.payments[0].body.metadata.rental_offer,'christmas');
 assert.equal(f.payments[0].body.metadata.pickup_date,'2026-12-26');
 assert.match(f.payments[0].body.success_url,/session_id=/);
});

test('public checkout rejects manipulated Christmas dates and ordinary multi-day requests before inventory allocation',async()=>{
 const f=checkoutFixture({christmas:true});
 for(const request of [{offer:'christmas',rentalDate:'2026-12-23',rentalEndDate:'2026-12-27'},{rentalDate:'2026-12-23',rentalEndDate:'2026-12-26'}]){
  const response=await f.post(request);assert.equal(response.status,400);
 }
 assert.equal(f.rpcCalls.length,0);assert.equal(f.payments.length,0);
});

test('a newly quoted Phoenix delivery fee cannot be omitted by a stale accepted total',async()=>{
 const f=checkoutFixture();
 const response=await f.post({acceptedTotalCents:9000,acceptedDepositCents:4500,promoCode:''});
 const review=await response.json();
 assert.equal(response.status,200);
 assert.equal(review.requiresPriceReview,true);
 assert.equal(review.deliveryFeeCents,10000);
 assert.equal(review.totalCents,review.subtotalCents-review.discountCents+review.deliveryFeeCents+review.taxCents);
 assert.equal(review.remainingBalanceCents,review.totalCents-review.depositCents);
 assert.equal(f.rpcCalls.length,0);assert.equal(f.payments.length,0);
});

test("individual checkout applies mileage fee before non-taxable delivery and percentage deposit",async()=>{
 const deliveryRule={id:"rule",active:true,categories:["Tables"],minimum_rental_subtotal_cents:4000,
  delivery_fee_override_cents:0,zone_overrides:{"20":2500,"30":5000}};
 for(const [deliveryMiles,expected] of [[15,2500],[25,5000]]){
  const fixture=checkoutFixture({deliveryRule,deliveryMiles});
  const response=await fixture.post({promoCode:""});const quote=await response.json();
  assert.equal(response.status,200);
  assert.equal(quote.deliveryFeeCents,expected);
  assert.equal(quote.taxCents,1480);
  assert.equal(quote.depositCents,(18500+expected)/2);
  assert.equal(quote.totalCents,18500+expected+1480);
  assert.equal(fixture.rpcCalls.length,0);
 }
});
