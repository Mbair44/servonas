import test,{mock} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {PGlite} from "@electric-sql/pglite";

test("Jira 171 zero dollar assisted booking action records the creator and schedules once",async(t)=>{
 const bin=process.env.JIRA171_PSQL,embedded=bin?null:new PGlite();
 t.after(async()=>{await embedded?.close();});
 if(embedded){
  for(const path of ["scripts/jira171_fixture.sql","supabase/migrations/20261217000300_jira171_booking_confirmation_events.sql","scripts/jira171_dispatch_fixture.sql"])
   await embedded.exec(readFileSync(new URL("../"+path,import.meta.url),"utf8"));
  const dispatch=readFileSync(new URL("../supabase/migrations/20261217000400_jira171_booking_dispatch.sql",import.meta.url),"utf8");
  await embedded.exec(dispatch.slice(0,dispatch.indexOf("-- Per-workspace"))+"\ncommit;");
 }
 const sql=async(s:string):Promise<string>=>{
  if(bin)return execFileSync(bin,["-X","-qAt","-v","ON_ERROR_STOP=1","-c",s],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  const result=await embedded!.exec(s);
  return (result.at(-1)?.rows??[]).map((r:any)=>Object.values(r).map(v=>typeof v==="object"?JSON.stringify(v):String(v)).join("|")).join("\n");
 };
 const q=(v:unknown)=>"'"+String(v).replace(/'/g,"''")+"'";
 const business="10000000-0000-4000-8000-000000000192",actor="80000000-0000-4000-8000-000000000192",
 request="60000000-0000-4000-8000-000000000192",item="30000000-0000-4000-8000-000000000192";
 await sql(`insert into businesses(id,name,timezone) values('${business}','Assisted fixture','UTC');
 insert into auth.users(id) values('${actor}');`);
 const schedules:Promise<string>[]=[];let payments=0,mobileAuthorized=true;
 const db:any={async rpc(name:string,p:any){
  assert.equal(name,"create_assisted_booking_with_confirmation_origin");
  const json=(v:unknown)=>q(JSON.stringify(v))+"::jsonb";
  try{const value=await sql(`select row_to_json(x) from create_assisted_booking_with_confirmation_origin(
   ${q(p.p_business_id)},${q(p.p_request_key)},${json(p.p_items)},${json(p.p_details)},null,${json(p.p_line_allocations)},null,null,null,
   ${q(p.p_creation_mode)},null,${q(p.p_actor)}) x`);
   return {data:[JSON.parse(value)],error:null};}catch(error){return {data:null,error};}
 },from(table:string){
  const c:any={};let id="";
  for(const k of ["select","ilike","maybeSingle","single"])c[k]=()=>c;
  c.eq=(key:string,value:string)=>{if(key==="id"||key==="assisted_request_key")id=value;return c;};
  c.then=(a:any,b:any)=>Promise.resolve().then(async()=>({data:table==="inventory_items"?[{id:item,name:"Rental",category:"Tables",daily_price_cents:10000,allow_quantity:true,stock_quantity:1,is_taxable:false}]:
   table==="booking_settings"?{timezone:"UTC",rental_deposit_percent:50}:table==="job_addon_catalog"?[]:
   table==="businesses"?{id:business,name:"Fixture",timezone:"UTC",industry_profile:"party_rental"}:
   table==="bookings"&&id?await sql(`select row_to_json(b) from (select id,booking_number,status,total_cents,
    jsonb_build_object('creationMode','create_only','quoteFingerprint',repeat('a',64)) assisted_pricing_snapshot from bookings where id=${q(id)}) b`).then(v=>v?JSON.parse(v):null):null,error:null})).then(a,b);
  return c;
 }};
 const mm=(path:string,namedExports:Record<string,unknown>)=>mock.module(new URL("../"+path,import.meta.url),{namedExports});
 mm("lib/workspace.ts",{resolveWorkspaceFinancialAccess:async()=>true,requireWorkspaceCapability:async()=>({supabase:db,business:{id:business,name:"Fixture",timezone:"UTC",industry_profile:"party_rental"},role:"owner",user:{id:actor}})});
 mm("lib/supabaseAdmin.ts",{getSupabaseAdmin:()=>db});
 mm("lib/bookingPush/schedule.ts",{scheduleBookingPush:()=>schedules.push(sql(`select count(*) from booking_confirmation_events where business_id='${business}'`))});
 mm("lib/automaticTaxPreview.ts",{loadAutomaticTaxPreviewConfiguration:async()=>({defaultTaxCode:null,settings:{taxEnabled:false,calculationMethod:"manual",manualTaxRateBasisPoints:0,displayMode:"exclusive",defaultInvoiceItemTaxable:false},provider:async()=>null})});
 mm("lib/rentalDatePricing.ts",{resolveRentalDatePrice:async()=>({dateAdjustedBasePriceCents:10000})});
 mm("lib/pricing/manualBookings.ts",{claimManualBookingAllowance:async()=>({allowed:true,usageId:null}),finalizeManualBookingAllowance:async()=>{}});
 mm("lib/rentalBookingJob.ts",{ensureRentalBookingJob:async()=>"70000000-0000-4000-8000-000000000192"});
 mm("lib/communications/rentalPaymentRequest.ts",{createRentalDepositPaymentRequest:async()=>{payments++;return {};}});
 mm("lib/communications/rentalBookingConfirmationSms.ts",{sendRentalBookingConfirmationSms:async()=>({ok:true})});
 const {createEmergencyAssistedBooking}=await import("../app/app/[businessSlug]/assisted-booking/actions");
 const form=new FormData();
 for(const [k,v] of Object.entries({rentalItems:JSON.stringify([{inventoryItemId:item,quantity:1,unitPriceCents:10000}]),
  rentalDate:new Date(Date.now()+7*86400000).toISOString().slice(0,10),requestKey:request,firstName:"Test",lastName:"Customer",
  email:"test@example.test",phone:"5555551234",address:"123 Main",city:"Mesa",zip:"85201",discount:"0",delivery:"0",
  overrideSubtotal:"true",subtotal:"0"}))form.set(k,v);
 const quote=await createEmergencyAssistedBooking("fixture",form);assert.ok(quote.quote,JSON.stringify(quote));assert.equal(quote.quote.totalCents,0);
 form.set("reviewedQuote",quote.quote.fingerprint);
 const result=await createEmergencyAssistedBooking("fixture",form);assert.ok(result.url,JSON.stringify(result));
 assert.equal(await sql(`select count(*) from booking_confirmation_events where booking_id='${request}' and source='manual' and actor_user_id='${actor}'`),"1");
 await createEmergencyAssistedBooking("fixture",form);
 assert.equal(await sql(`select count(*) from booking_confirmation_events where booking_id='${request}'`),"1");
 assert.equal(payments,0);assert.deepEqual(await Promise.all(schedules),["1","1"]);
 const mobileApi=await import("../lib/mobileApi");
 mm("lib/mobileApi.ts",{...mobileApi,createMobileAuthorizationContext:async()=>({supabase:db,user:{id:actor},
  workspaces:mobileAuthorized?[{id:business,membershipRole:"owner"}]:[],techniciansByBusinessId:new Map()})});
 const fingerprint="a".repeat(64);
 mm("lib/mobileRentalPreview.ts",{mobileRentalQuoteFingerprint:()=>fingerprint,previewMobileRentalQuote:async()=>({
  timezone:"UTC",availability:{available:true},quote:{lines:[{id:item,quantity:1,unitPriceCents:0}],addons:[],
   subtotalCents:0,discountCents:0,deliveryFeeCents:0,taxCents:0,totalCents:0,depositCents:0,taxableSubtotalCents:0,
   taxSnapshot:{settings:{calculationMethod:"manual"},lines:[{id:"delivery",taxable:false,taxCents:0}]},
 }})});
 const {POST}=await import("../app/api/v1/mobile/businesses/[businessId]/bookings/rental/route");
 const mobileRequest="60000000-0000-4000-8000-000000000193",date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
 const body={idempotencyKey:mobileRequest,rentalDate:date,customer:{firstName:"Test",lastName:"Customer",phone:"5555551234"},
  delivery:{address:"123 Main",city:"Mesa",zip:"85201"},items:[{inventoryItemId:item,quantity:1}],
  schedule:{eventDate:date,eventStartTime:"09:00",pickupDate:date,pickupTime:"17:00"},
  verifiedDelivery:{address:{line1:"123 Main",city:"Mesa",state:"AZ",postalCode:"85201",country:"US"}},
  reviewedQuoteFingerprint:fingerprint};
 const submit=()=>POST(new Request("https://fixture.test",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}),{params:Promise.resolve({businessId:business})});
 mobileAuthorized=false;assert.equal((await submit()).status,403);mobileAuthorized=true;
 const mobile=await submit();assert.equal(mobile.status,200,JSON.stringify(await mobile.clone().json()));
 assert.equal(await sql(`select count(*) from booking_confirmation_events where booking_id='${mobileRequest}' and source='manual' and actor_user_id='${actor}'`),"1");
 assert.equal((await submit()).status,200);
 assert.equal(await sql(`select count(*) from booking_confirmation_events where booking_id='${mobileRequest}'`),"1");
});
