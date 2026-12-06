import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import * as setupService from '../lib/rentalSetupService.ts';
import * as deliveryRules from '../lib/rentalDeliveryRules.ts';
import {calculateBookingTax} from '../lib/bookingTax.ts';
import * as rentalOffer from '../lib/thanksgivingRentalOffer.ts';

// Execute the real route, replacing only I/O and unrelated rental pricing dependencies.
function checkoutFixture({payLater=false,providerFailure=false,inactiveTax=false,persistenceFailure=false,orderWidePromo=false,customerAddon=false, setupRates=null as Record<string,number>|null, setupGate=true, setupTax=false, deliveryMinimum=0}={}){
 const diagnosticCalls:unknown[][]=[];
 const writes:Array<{table:string;value:Record<string,any>}>=[],payments:any[]=[],rpcCalls:string[]=[],providerLines:any[]=[];
 const rows:Record<string,any>={booking_settings:{business_id:'tenant',rental_deposit_percent:50,timezone:'America/Phoenix'},businesses:{id:'tenant',name:'Tenant'},business_website_settings:null,delivery_fee_settings:{enabled:true,delivery_taxable:false},booking_availability:[{start_time:'00:00',end_time:'23:59'}],booking_blackouts:[],business_payment_accounts:{provider_account_id:'acct_tenant'},inventory_items:[{id:'rental',business_id:'tenant',daily_price_cents:18500,stock_quantity:1,is_taxable:true}],inventory_item_booking_options:[],job_addon_catalog:customerAddon?[{id:'addon',business_id:'tenant',name:'Catalog add-on',description:null,default_unit_price_cents:15000,is_taxable:true,max_customer_quantity:1,inventory_item_id:null,compatibility_required:false,customer_visible:true,visibility:'public_future'}]:[],job_addon_applicable_inventory_items:[],job_addon_compatible_inventory_items:[],business_billing_settings:{tax_enabled:true,tax_calculation_method:'automatic',tax_display_mode:'exclusive',default_tax_rate_basis_points:620,default_invoice_item_taxable:true},customers:{id:'customer',tax_exempt:false},bookings:{customer_id:'customer'},booking_items:[{id:'line',inventory_item_id:'rental',unit_price_cents:18500,date_pricing_snapshot:{dateAdjustedBasePriceCents:18500,originalBasePriceCents:18500}}]};
 if(setupRates){
  rows.inventory_items=[{id:'tables',business_id:'tenant',category:'Tables',stock_quantity:4,allow_quantity:true,is_taxable:false},{id:'chairs',business_id:'tenant',category:'Chairs',stock_quantity:24,allow_quantity:true,is_taxable:false}];
  rows.booking_items=rows.inventory_items.map((item:any)=>({id:item.id,inventory_item_id:item.id,unit_price_cents:item.id==='chairs'?250:750,date_pricing_snapshot:{dateAdjustedBasePriceCents:item.id==='chairs'?250:750,originalBasePriceCents:item.id==='chairs'?250:750}}));
  rows.rental_setup_service_settings={enabled:true,service_name:'Furniture setup',service_description:'Arranged before arrival',minimum_charge_cents:setupRates.Tables?1500:0,prices_by_category:setupRates};
  rows.business_billing_settings.tax_enabled=setupTax;
 }
 if(deliveryMinimum)rows.rental_delivery_rules={active:true,categories:[],minimum_rental_subtotal_cents:deliveryMinimum,delivery_fee_override_cents:null};
 const db={from(table:string){let value:Record<string,any>|undefined;const query:any={};for(const method of ['select','eq','ilike','in','match','lt','gt','limit','order','maybeSingle','single'])query[method]=()=>query;query.update=(v:Record<string,any>)=>{value=v;return query;};query.then=(resolve:(r:unknown)=>unknown)=>{if(value)writes.push({table,value});return Promise.resolve(resolve({data:value?null:rows[table],error:persistenceFailure&&value?.tax_snapshot&&table==='bookings'?{message:'write failed'}:null}));};return query;},async rpc(name:string){rpcCalls.push(name);return {data:name==='create_public_booking_quantities_timed'||name==='create_public_booking_with_customer_addons'?{booking_id:'new-booking',booking_number:123}:null,error:null};}};
 const noop=async()=>({ok:true});
 const modules:Record<string,unknown>={
  'next/server':{NextResponse:{json:(value:unknown,init?:ResponseInit)=>Response.json(value,init)}},
  stripe:class{checkout={sessions:{create:async(body:unknown,options:unknown)=>{payments.push({body,options});return {id:'cs_test',url:'https://checkout.stripe.com/test'};}}};},
  '@/lib/thanksgivingRentalOffer':rentalOffer,
  '@/lib/rentalPower':{rentalPowerRequirement:()=>({hasUnconfiguredItems:false,totalOutlets:0,instructions:[]})},
  '@/lib/rentalPaymentPolicy':{rentalPublicPaymentPolicy:()=>({depositPercent:payLater?0:50,requiresOnlineDeposit:!payLater,onlinePaymentsReady:!payLater})},
  '@/lib/pricing/persistPaymentAllocation':{persistPaymentAllocation:async()=>null,associatePaymentAllocationCheckout:noop},
  '@/lib/pricing/platformFeeEngine':{preparePlatformFee:async()=>null},
  '@/app/api/public-booking/[businessSlug]/mixed-cart/checkout/route':{},
  '@/lib/rentalSetupService':setupService,
  '@/lib/setupCheckoutGate':{setupServiceCheckoutEnabledForBusiness:()=>setupGate},
  '@/lib/rentalDeliveryRules':deliveryRules,
  '@/lib/bookingTax':{calculateBookingTax},
  '@/lib/stripeTaxCodes':{resolveRentalStripeTaxCode:({itemTaxCode,categoryTaxCode,businessDefaultTaxCode}:any)=>({taxCode:itemTaxCode??categoryTaxCode??businessDefaultTaxCode??null,source:null})},
  '@/lib/bookingTaxDiagnostics':{bookingTaxLineDiagnostics:()=>[]},
  '@/lib/bookingTaxProvider':{logInactiveBookingTaxSettings:async(...args:unknown[])=>{diagnosticCalls.push(args);},bookingTaxProvider:()=>async(lines:any[])=>{providerLines.push(lines);if(providerFailure)throw Object.assign(Error('offline'),{code:inactiveTax?'stripe_tax_inactive':'other'});return {calculationId:'calc_test',lines:lines.map(line=>({id:line.id,taxCents:Math.round(line.amountCents*.08)}))};}},
  '@/lib/supabaseAdmin':{getSupabaseAdmin:()=>db},
  '@/lib/stripeConnect':{stripePaymentsReady:()=>!payLater},
  '@/lib/googleAddress':{verifyGooglePlace:async()=>({streetAddress:'123 Main',city:'Mesa',postalCode:'85201',state:'AZ',country:'US'})},
  '@/lib/cancellationPolicy':{cancellationPolicyError:()=>null},
  '@/lib/rentalPolicies':{DEFAULT_WEATHER_POLICY:'weather',DEFAULT_RENTAL_WAIVER_POLICY:'waiver'},
  '@/lib/rentalDatePricing':{resolveRentalDatePrice:async(_db:unknown,{rentalItemId}:any)=>{const price=setupRates?(rentalItemId==="tables"?750:250):18500;return {dateAdjustedBasePriceCents:price,originalBasePriceCents:price};}},
  '@/lib/rentalPricing':{calculateRentalCalendarDays:()=>1,applyRentalDatePrice:(p:unknown)=>({...p as object,totalUnitPriceCents:(p as any).dateAdjustedBasePriceCents}),resolveRentalPricingRules:()=>({}),resolveRentalDurationRules:()=>({standardRentalHours:24}),rentalDurationAdjustment:()=>({durationAdjustmentCents:0})},
  '@/lib/rentalOperators':{operatorCharge:()=>({chargeCents:0,selected:false})},
  '@/lib/discounts':{validateRentalPromo:async()=>({ok:true,discountCents:5000,code:'SAVE',snapshot:{appliesTo:orderWidePromo?'order':'selected_items'}})},
  '@/lib/deliveryQuote':{quoteBusinessDelivery:async()=>({eligible:true,feeCents:setupRates?2500:10000,taxCents:0,snapshot:{rule:{taxable:false}}}),deliveryQuoteMessage:()=>''},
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
 };
 const exports:any={};const code=ts.transpileModule(readFileSync(new URL('../app/api/checkout/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
 runInNewContext(code,{exports,require:(name:string)=>{if(!(name in modules))throw Error(`Unexpected dependency ${name}`);return modules[name];},process:{env:{STRIPE_SECRET_KEY:'test',SETUP_SERVICE_CHECKOUT_ENABLED:setupGate?'true':undefined,GOOGLE_MAPS_API_KEY:'test',NEXT_PUBLIC_GOOGLE_MAPS_API_KEY:'test'}},console});
 const body={businessSlug:'tenant',items:[{inventoryItemId:'rental',quantity:1}],rentalDate:'2026-10-03',rentalEndDate:'2026-10-03',firstName:'Test',lastName:'Customer',email:'test@example.com',phone:'123',address:'123 Main',city:'Mesa',zipCode:'85201',startTime:'09:00',endTime:'17:00',agreementAccepted:true,depositAccepted:true,finalPaymentAccepted:true,weatherPolicyText:'weather',rentalWaiverPolicyText:'waiver',promoCode:'SAVE',googlePlaceId:'place'};
 const post=(extra={})=>exports.POST(new Request('https://example.com/api/checkout',{method:'POST',body:JSON.stringify({...body,...(setupRates?{promoCode:"",items:[{inventoryItemId:"tables",quantity:4},{inventoryItemId:"chairs",quantity:24}]}:{}),...extra})})) as Promise<Response>;
 return {post,writes,payments,rpcCalls,providerLines,diagnosticCalls};
}
test('real checkout reviews first, then persists tax and charges precisely the reviewed deposit',async()=>{
 const f=checkoutFixture();const review=await (await f.post()).json();assert.equal(review.totalCents,24580);assert.equal(review.depositCents,12290);assert.equal(f.writes.length,0);assert.equal(f.rpcCalls.length,0);assert.equal(f.payments.length,0);
 const result=await f.post({acceptedTotalCents:review.totalCents,acceptedDepositCents:review.depositCents});assert.equal(result.status,200);
 const saved=f.writes.find(row=>row.table==='bookings'&&row.value.tax_snapshot)!.value;
 assert.equal(f.diagnosticCalls.length,0);assert.equal(saved.tax_cents,1080);assert.equal(saved.total_cents,24580);assert.equal(saved.taxable_subtotal_cents,13500);assert.equal(saved.deposit_cents,12290);assert.equal(saved.balance_due_cents,12290);
 assert.equal(f.payments[0].body.line_items[0].price_data.unit_amount,saved.deposit_cents);assert.equal(f.payments[0].body.metadata.total_cents,String(saved.total_cents));assert.equal(f.payments[0].options.stripeAccount,'acct_tenant');
 assert.equal(f.providerLines[0][0].amountCents,13500);assert.equal(f.providerLines[0].length,1);
});
test('order-wide promo discounts the authoritative delivery fee before tax and payment',async()=>{const f=checkoutFixture({orderWidePromo:true});const review=await (await f.post()).json();assert.equal(review.totalCents,24720);assert.equal(review.depositCents,12360);assert.deepEqual(f.providerLines[0].map((line:any)=>[line.id,line.amountCents]),[['rental',15254]]);const result=await f.post({acceptedTotalCents:review.totalCents,acceptedDepositCents:review.depositCents});assert.equal(result.status,200);const saved=f.writes.find(row=>row.table==='bookings'&&row.value.tax_snapshot)!.value;assert.equal(saved.discount_cents,5000);assert.equal(saved.total_cents,24720);assert.equal(saved.tax_snapshot.lines.find((line:any)=>line.id==='delivery').discountCents,1754);assert.equal(f.payments[0].body.line_items[0].price_data.unit_amount,12360);});
test('real invoice-later checkout stores full tax-inclusive balance without a Stripe payment',async()=>{const f=checkoutFixture({payLater:true});const review=await (await f.post()).json();assert.equal(review.depositCents,0);const result=await (await f.post({acceptedTotalCents:review.totalCents,acceptedDepositCents:0})).json();assert.equal(result.paymentMode,'invoice_later');assert.equal(f.payments.length,0);const confirmed=f.writes.find(row=>row.value.status==='confirmed'&&row.table==='bookings')!.value;assert.equal(confirmed.balance_due_cents,24580);});
test('tax provider outage blocks reservation and payment',async()=>{
 const f=checkoutFixture({providerFailure:true});
 assert.equal((await f.post({acceptedTotalCents:23500,acceptedDepositCents:11750})).status,503);
 assert.equal(f.rpcCalls.length,0);assert.equal(f.writes.length,0);assert.equal(f.payments.length,0);
});
test('tax snapshot persistence failure expires the new hold before payment',async()=>{const f=checkoutFixture({persistenceFailure:true});assert.equal((await f.post({acceptedTotalCents:24580,acceptedDepositCents:12290})).status,500);assert.equal(f.payments.length,0);assert.ok(f.writes.some(row=>row.table==='bookings'&&row.value.status==='expired'));});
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
 assert.equal(review.customerAddonQuote,true);assert.equal(review.totalCents,40780);assert.equal(review.depositCents,20390);
 assert.deepEqual(f.providerLines[0].map((line:any)=>[line.id,line.amountCents]),[['rental',13500],['customer_addon:addon',15000]]);
 const result=await f.post({customerCatalogAddons:[{catalogId:'addon',quantity:1}],customerAddonRequestKey:'123e4567-e89b-42d3-a456-426614174000',acceptedTotalCents:review.totalCents,acceptedDepositCents:review.depositCents});
 assert.equal(result.status,200);assert.ok(f.rpcCalls.includes('create_public_booking_with_customer_addons'));assert.equal(f.payments[0].body.line_items[0].price_data.unit_amount,20390);
});
test('catalog add-ons fail closed when server eligibility changes',async()=>{
 const f=checkoutFixture();const response=await f.post({customerCatalogAddons:[{catalogId:'addon',quantity:1}]});assert.equal(response.status,409);assert.equal(f.rpcCalls.length,0);
});

for(const fixture of [
 {selected:true,fee:2400,total:13900,due:6950},
 {selected:false,fee:0,total:11500,due:5750},
 {selected:true,fee:0,total:11500,due:5750,free:true},
 {selected:true,fee:2400,total:14092,due:7046,tax:true},
]){
 test(`individual setup lifecycle: selected=${fixture.selected}, fee=${fixture.fee}, tax=${Boolean(fixture.tax)}`,async()=>{
  const f=checkoutFixture({setupRates:fixture.free?{Tables:0,Chairs:0}:{Tables:300,Chairs:50},setupTax:fixture.tax});
  const review=await (await f.post({setupSelected:fixture.selected,setupFeeCents:1})).json();
  assert.equal(review.totalCents,fixture.total);
  assert.equal(review.depositCents,fixture.due);
  assert.equal(review.remainingBalanceCents,fixture.due);
  assert.equal(f.rpcCalls.length,0);
  const response=await f.post({setupSelected:fixture.selected,acceptedTotalCents:fixture.total,acceptedDepositCents:fixture.due,setupFeeCents:1});
  assert.equal(response.status,200,JSON.stringify(await response.json()));
  const saved=f.writes.find(row=>row.table==='bookings'&&row.value.tax_snapshot)!.value;
  const setup=setupService.readAcceptedRentalSetup(saved.tax_snapshot);
  assert.equal(setup?.selected,fixture.selected);
  assert.equal(setup?.feeCents,fixture.fee);
  assert.equal(setup?.name,'Furniture setup');
  assert.equal(JSON.stringify(saved.tax_snapshot.setupService.quantities),JSON.stringify({Tables:4,Chairs:24}));
  assert.equal(saved.total_cents,fixture.total);
  assert.equal(saved.balance_due_cents,fixture.due);
  assert.equal(f.payments[0].body.line_items[0].price_data.unit_amount,fixture.due);
 });
}

test("individual setup fails closed with its release gate disabled",async()=>{
 const f=checkoutFixture({setupGate:false,setupRates:{Tables:300,Chairs:50}});
 assert.equal((await f.post({setupSelected:true})).status,409);
 assert.equal(f.rpcCalls.length,0);
});

test("setup does not satisfy the rental delivery minimum",async()=>{
 const f=checkoutFixture({setupRates:{Tables:300,Chairs:50},deliveryMinimum:10000});
 assert.equal((await f.post({setupSelected:true,acceptedTotalCents:13900,acceptedDepositCents:6950})).status,422);
 assert.equal(f.rpcCalls.length,0);
 assert.equal(f.payments.length,0);
});
