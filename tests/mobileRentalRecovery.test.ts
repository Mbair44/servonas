import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import {mobileRentalBookingDataSchema} from "../packages/shared/src/index.ts";

test("V2 retries recover a committed booking after a job link failure", async () => {
 const input = {idempotencyKey:"00000000-0000-4000-8000-000000000001",reviewedQuoteFingerprint:"quote",schedule:{},verifiedDelivery:{},items:[],customer:{},delivery:{}};
 const business = {timezone:"America/Phoenix",industry_profile:"party_rental"};
 const quote = {lines:[],addons:[],totalCents:12345,taxSnapshot:{calculationId:"manual",settings:{calculationMethod:"manual"},lines:[{id:"delivery",taxable:false,taxCents:0,taxableBasisCents:0}]}};
 let booking: Record<string, any> | null = null;
 let reservations = 0, claims = 0, consumed = 0, previews = 0, jobAttempts = 0;
 const jobs = new Set<string>();
 const db = {
  from(table: string) {
   const query = {
    select:()=>query,
    eq:()=>query,
    maybeSingle:async()=>({data:table==="businesses"?business:booking}),
    single:async()=>({data:booking}),
   };
   return query;
  },
  async rpc(name: string) {
   assert.equal(name,"create_assisted_booking_with_confirmation_origin");
   reservations++;
   booking = {id:"00000000-0000-4000-8000-000000000002",booking_number:"123",status:"pending_payment",total_cents:12345,assisted_pricing_snapshot:{quoteFingerprint:"quote"}};
   return {data:[{booking_id:booking.id,booking_number:"123"}]};
  },
 };
 const modules: Record<string, unknown> = {
  "@servonas/shared":{mobileRentalBookingRequestSchema:{safeParse:(data:unknown)=>({success:true,data})},mobileRentalBookingDataSchema},
  "@/lib/mobileApi":{createMobileAuthorizationContext:async()=>({supabase:db,user:{id:"staff"}}),newMobileRequestId:()=>"request",requireMobileWorkspace:()=>({membershipRole:"owner"})},
  "@/lib/mobileApiResponse":{handleMobileApiError:(error:Error)=>({error:error.message}),mobileSuccess:(data:unknown)=>data},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>db},
  "@/lib/access":{canManageCustomers:()=>true},
  "@/lib/pricing/manualBookings":{claimManualBookingAllowance:async()=>{claims++;return {allowed:true,usageId:"usage"};},finalizeManualBookingAllowance:async (_db:unknown, args:{bookingId:string})=>{assert.equal(args.bookingId,booking?.id);consumed++;}},
  "@/lib/rentalBookingJob":{ensureRentalBookingJob:async (_db:unknown,id:string)=>{jobs.add(id);if(++jobAttempts===1)throw new Error("job link failed");return "00000000-0000-4000-8000-000000000003";}},
  "@/lib/mobileRentalPreview":{previewMobileRentalQuote:async()=>{assert.equal(++previews,1);return {quote,timezone:"America/Phoenix",availability:{availability:true},delivery:null,taxDisplayMode:"exclusive"};},mobileRentalQuoteFingerprint:()=>"quote"},
 };
 const source = readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/bookings/rental/route.ts",import.meta.url),"utf8");
 const exports: Record<string, any> = {};
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:(id:string)=>modules[id]});
 const post = () => exports.POST({json:async()=>input},{params:Promise.resolve({businessId:"tenant"})});
 assert.equal((await post()).error,"job link failed");
 const saved = JSON.stringify(booking);
 const recovered = await post();
 assert.equal(recovered.jobId,"00000000-0000-4000-8000-000000000003");
 assert.equal(recovered.bookingNumber,123);
 assert.equal(recovered.duplicate,true);
 assert.equal(recovered.totalCents,12345);
 assert.equal(JSON.stringify(booking),saved);
 assert.deepEqual([reservations,claims,consumed,jobs.size],[1,1,1,1]);
});
