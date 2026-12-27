import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import * as pricing from '../lib/assistedRentalItems.ts';
import * as bundles from '../lib/rentalBundleResolver.ts';
import * as bookingTax from '../lib/bookingTax.ts';
import * as deliveryRules from '../lib/rentalDeliveryRules.ts';
import * as deliveryAmount from '../lib/assistedDeliveryAmount.ts';
const source=readFileSync(new URL('../app/app/[businessSlug]/assisted-booking/actions.ts',import.meta.url),'utf8');
function fixture(fail=false,financial=true){
 const calls:any[]=[],jobs:string[]=[],payments:string[]=[],messages:string[]=[];
 const items=[{id:'a',name:'Monsoon',daily_price_cents:22500,allow_quantity:true,stock_quantity:2},{id:'b',name:'Castle',daily_price_cents:18500,allow_quantity:false,stock_quantity:1},{id:'00000000-0000-4000-8000-000000000001',default_unit_price_cents:1000,is_taxable:false}];
 const query:any={select:()=>query,eq:()=>query,ilike:()=>query,maybeSingle:()=>query,then:(resolve:any)=>resolve({data:items,error:null})};
 const db={from:()=>query,rpc:async(name:string,args:any)=>{calls.push({name,args});return fail?{error:{message:'Castle is already reserved for that rental period.'}}:{data:{booking_id:'booking',booking_number:123}};}};
 const modules:Record<string,any>={
  '@/lib/rentalBundleResolver':bundles,
  '@/lib/rentalDeliveryRules':deliveryRules,'@/lib/assistedDeliveryAmount':deliveryAmount,
  '@/lib/publicRentalPackages':{loadPublicRentalPackages:async()=>[{card:{id:'package',name:'Party package',weekdayCents:15000,weekendCents:15000},items:[{inventoryItemId:'a',quantity:1}],priceForDate:()=>15000}]},
  '@/lib/bookingPush/schedule':{scheduleBookingPush:()=>undefined},
  '@/lib/googleAddress':{resolveGoogleAddress:async()=>({status:'unverified'}),verifyGooglePlace:async()=>null},
  '@/lib/workspace':{resolveWorkspaceFinancialAccess:async()=>financial,requireWorkspaceCapability:async()=>({supabase:db,business:{id:'tenant',name:'Business',industry_profile:'party_rental'},role:'owner',user:{id:'staff'}})},
  '@/lib/access':{canManageCustomers:()=>true},'@/lib/supabaseAdmin':{getSupabaseAdmin:()=>db},
  '@/lib/rentalBookingJob':{ensureRentalBookingJob:async(_:unknown,id:string)=>jobs.push(id)},
  '@/lib/communications/rentalBookingConfirmationSms':{sendRentalBookingConfirmationSms:async()=>{messages.push('sms');}},
  '@/lib/communications/rentalPaymentRequest':{createRentalDepositPaymentRequest:async(id:string)=>{payments.push(id);return {expiresAt:'2035-01-01',smsSent:true};}},
  '@/lib/automaticTaxPreview':{loadAutomaticTaxPreviewConfiguration:async()=>({defaultTaxCode:null,settings:{taxEnabled:false,calculationMethod:'manual',manualTaxRateBasisPoints:0,displayMode:'exclusive',defaultInvoiceItemTaxable:false},provider:async()=>({calculationId:'fixture',lines:[]})})},
  '@/lib/rentalDatePricing':{resolveRentalDatePrice:async(_:unknown,input:any)=>({dateAdjustedBasePriceCents:input.rentalItemId==='b'?18500:22500})},
  '@/lib/stripeTaxCodes':{resolveRentalStripeTaxCode:()=>({taxCode:null}),resolveStripeTaxClassification:(input:any)=>({taxable:input.taxable??input.defaultTaxable,taxCode:null}),resolveCatalogAddonTaxClassification:(input:any)=>({taxable:input.taxable,taxCode:null})},
  '@/lib/taxLifecycle/accepted':{bindTenantTaxLifecycle:(snapshot:any)=>snapshot,loadTenantTaxEligibility:async()=>null},
  '@/lib/bookingTax':bookingTax,
  '@/lib/rentalBookingPresentation':{resolveMixedBookingPresentation:()=>null},
  '@/lib/smsConsent':{STAFF_BOOKING_SMS_CONSENT_VERSION:'version',webBookingSmsConsentDisclosure:()=> 'disclosure'},
  '@/lib/assistedRentalItems':pricing,
  '@/lib/pricing/manualBookings':{claimManualBookingAllowance:async()=>({allowed:true,usageId:null,remaining:null}),finalizeManualBookingAllowance:async()=>undefined},
  '@/lib/rentalSetupService':{quoteSetupServiceSelection:()=>({selected:null,selectedProducts:[],rawServiceSubtotalCents:0,minimumChargeAdjustmentCents:0}),setupServiceSelectionSnapshot:()=>null},
 };
 const exports:any={};runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Error,FormData,require:(id:string)=>id==='node:crypto'?{createHash}:modules[id]});
 const form=new FormData();for(const [k,v] of Object.entries({rentalItems:JSON.stringify([{inventoryItemId:'a',quantity:1,unitPriceCents:22500},{inventoryItemId:'b',quantity:1,unitPriceCents:18500}]),discount:'50',delivery:'50',tax:'0',deposit:'205',rentalDate:'2035-01-01',requestKey:'request',firstName:'Test',lastName:'Customer',email:'test@example.com',phone:'555',address:'123 Main',city:'Mesa',zip:'85201',smsConsent:'true'}))form.set(k,v);
 return {calls,jobs,payments,messages,form,run:async()=>{const first=await exports.createEmergencyAssistedBooking('business',form);if(first.quote){form.set('reviewedQuote',first.quote.fingerprint);return exports.createEmergencyAssistedBooking('business',form);}return first;}};
}
test('action sends all rentals and staff consent in one tenant-scoped atomic call before job/payment',async()=>{
 const f=fixture();const result=await f.run();assert.ok(result.url,JSON.stringify(result));assert.equal(f.calls.length,1);assert.equal(f.calls[0].name,'create_assisted_booking_with_confirmation_origin');assert.equal(f.calls[0].args.p_creation_mode,'payment_link');assert.equal(f.calls[0].args.p_business_id,'tenant');assert.equal(f.calls[0].args.p_actor,'staff');assert.equal(f.calls[0].args.p_items.length,2);assert.equal(f.calls[0].args.p_details.deposit,10250);assert.equal(f.calls[0].args.p_details.smsConsent,true);assert.deepEqual(f.jobs,['booking']);assert.deepEqual(f.payments,['booking']);
});
test('action carries selected staff add-ons into the atomic booking request before the payment link',async()=>{
 const f=fixture();f.form.set('staffAddons',JSON.stringify([{catalogId:'00000000-0000-4000-8000-000000000001',quantity:1}]));const result=await f.run();assert.ok(result.url,JSON.stringify(result));assert.equal(JSON.stringify(f.calls[0].args.p_details.staffAddons),JSON.stringify([{catalogId:'00000000-0000-4000-8000-000000000001',quantity:1}]));assert.deepEqual(f.payments,['booking']);
});
test('zero-total assisted bookings skip the payment link and use booking confirmation',async()=>{
 assert.match(source,/zeroTotal=calculated\.totalCents===0/);assert.match(source,/!zeroTotal&&deposit<=0/);assert.match(source,/if\(zeroTotal\)/);assert.match(source,/sendRentalBookingConfirmationSms/);assert.doesNotMatch(source,/createRentalDepositPaymentRequest\(created\.booking_id\);\n  if/);
});
test('availability failure returns item name without redirect or payment and preserves submitted data',async()=>{const f=fixture(true);const before=Array.from(f.form.entries());const result=await f.run();assert.match(result.error,/Castle/);assert.equal(result.url,undefined);assert.deepEqual(f.jobs,[]);assert.deepEqual(f.payments,[]);assert.deepEqual(Array.from(f.form.entries()).filter(([key])=>key!=='reviewedQuote'),before);});
test('foreign item and malformed amount fail before any reservation',async()=>{const f=fixture();f.form.set('rentalItems',JSON.stringify([{inventoryItemId:'foreign',quantity:1,unitPriceCents:1}]));assert.ok((await f.run()).error);assert.equal(f.calls.length,0);});

test('assisted booking accepts a phone-first customer without storing a synthetic email address',()=>{
 assert.doesNotMatch(source,/\|\|!email\|\|!phone/);
 assert.match(source,/const emailWasOmitted=!email/);
 assert.match(source,/assisted-\$\{requestKey\}@no-email\.servonas\.invalid/);
 assert.match(source,/\.update\(\{email:null\}\)/);
});

test('shared job builder includes all rental name snapshots and quantities',async()=>{
 const writes:any[]=[];
 const booking={id:'booking',business_id:'tenant',customer_id:'customer',event_start_time:'09:00',event_end_time:'17:00',delivery_address:'123 Main',subtotal_cents:41000,total_cents:41000,bookings_items:[{rental_date:'2035-01-01',quantity:1,item_name_snapshot:'Monsoon',inventory_items:{name:'Renamed item'}},{rental_date:'2035-01-01',quantity:1,item_name_snapshot:'Castle',inventory_items:{name:'Castle'}}]};
 const db={from(table:string){const q:any={};let inserted=false;for(const method of ['select','eq','is','limit','maybeSingle','single','update'])q[method]=()=>q;q.insert=(value:unknown)=>{writes.push(value);inserted=true;return q;};q.then=(resolve:any)=>resolve({data:table==='bookings'?booking:table==='businesses'?{timezone:'America/Phoenix'}:table==='service_locations'?{id:'location'}:inserted?{id:'job'}:null,error:null});return q;}};
 const exports:any={};runInNewContext(ts.transpileModule(readFileSync(new URL('../lib/rentalBookingJob.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,process:{env:{}},require:(id:string)=>id.includes('rentalBookingPresentation')?{resolveMixedBookingPresentation:()=>null}:{zonedDateTimeToUtc:(date:string,time:string)=>new Date(`${date}T${time}:00Z`)}});
 await exports.ensureRentalBookingJob(db,'booking');assert.equal(writes.length,1);assert.match(writes[0].description,/Monsoon × 1/);assert.match(writes[0].description,/Castle × 1/);assert.doesNotMatch(writes[0].description,/Renamed item/);
});

test('web assisted package booking uses one tenant-scoped atomic reservation and financial snapshot RPC',()=>{
 assert.match(source,/loadPublicRentalPackages/);assert.match(source,/allocateBundleRevenue/);assert.match(source,/create_assisted_booking_with_confirmation_origin/);
 assert.match(source,/p_bundle_snapshot/);assert.match(source,/p_selection_snapshot/);assert.match(source,/p_details:details/);
 assert.ok(source.indexOf('create_assisted_booking_with_confirmation_origin')<source.indexOf('await ensureRentalBookingJob'));
});

test('create-only assisted booking reserves through the same tenant RPC without payment or communication',async()=>{
 const f=fixture();f.form.set('creationMode','create_only');const result=await f.run();
 assert.match(decodeURIComponent(result.url??''),/created unpaid/);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].name,'create_assisted_booking_with_confirmation_origin');
 assert.equal(f.calls[0].args.p_creation_mode,'create_only');
 assert.equal(f.calls[0].args.p_business_id,'tenant');assert.equal(f.calls[0].args.p_actor,'staff');
 assert.deepEqual(f.jobs,['booking']);assert.deepEqual(f.payments,[]);assert.deepEqual(f.messages,[]);
});


test('assisted package and individual rentals share inventory and preserve separate prices',async()=>{
 const f=fixture();f.form.set('bundleId','package');
 const result=await f.run();assert.ok(result.url,JSON.stringify(result));
 const args=f.calls[0].args;
 assert.equal(args.p_bundle_id,'package');
 assert.equal(args.p_items.find((line:any)=>line.inventoryItemId==='a').quantity,2);
 assert.equal(args.p_package_price_cents,15000+22500+18500);
 assert.equal(args.p_line_allocations.find((line:any)=>line.inventoryItemId==='a').lineTotalCents,15000+22500);
 assert.equal(args.p_line_allocations.reduce((sum:number,line:any)=>sum+line.lineTotalCents,0),56000);
});

test('assisted package rejects combined quantities exceeding stock',async()=>{
 const f=fixture();f.form.set('bundleId','package');
 f.form.set('rentalItems',JSON.stringify([{inventoryItemId:'a',quantity:2,unitPriceCents:22500}]));
 assert.match((await f.run()).error??'',/quantity.*unavailable/);assert.equal(f.calls.length,0);
});

test('assisted package can be booked without individual rentals',async()=>{
 const f=fixture();f.form.set('bundleId','package');f.form.set('rentalItems','[]');
 const result=await f.run();assert.ok(result.url,JSON.stringify(result));
 assert.equal(f.calls[0].args.p_package_price_cents,15000);
});

test('restricted manager creates only an unpaid booking with canonical prices and no communications',async()=>{
 const f=fixture(false,false);
 f.form.set('creationMode','payment_link');f.form.set('overrideSubtotal','true');f.form.set('subtotal','0.01');
 f.form.set('rentalItems',JSON.stringify([{inventoryItemId:'a',quantity:1,unitPriceCents:1}]));
 const result=await f.run();
 assert.ok(result.url,JSON.stringify(result));
 assert.equal(f.calls[0].args.p_creation_mode,'create_only');
 assert.equal(f.calls[0].args.p_items[0].unitPriceCents??f.calls[0].args.p_items[0].unit_price_cents,22500);
 assert.deepEqual(f.payments,[]);assert.deepEqual(f.messages,[]);
});
