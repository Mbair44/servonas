import test from "node:test";
import assert from "node:assert/strict";
import {canRecoverBookingCommunications,isRecoverySameOrigin} from "../lib/communications/bookingRecoveryAuthorization";
import {readBookingCommunicationRecovery,parseRecoverySend,executeBookingCommunicationRecovery,publicRecoveryPreview} from "../lib/communications/bookingCommunicationRecoveryService";
import {BookingRecoveryError} from "../lib/communications/bookingRecoveryError";
import type {SupabaseClient} from "@supabase/supabase-js";

const bookingId="11111111-1111-4111-8111-111111111111";
const businessId="tenant-a";
type Event={channel:string;template_key:string;status:string;provider_message_id:string|null};
function fixture(options:{events?:Event[];consent?:string;ledger?:string;status?:string;failTable?:string}={}){
 const rows:Record<string,Record<string,unknown>[]> = {
  bookings:[{id:bookingId,business_id:businessId,job_id:"job-a",customer_id:"customer-a",booking_number:188,status:options.status??"confirmed",amount_paid_cents:10424,paid_at:"2026-12-21",sms_consent:true}],
  jobs:[{id:"job-a",business_id:businessId,job_number:158,is_deleted:false}],
  customers:[{id:"customer-a",business_id:businessId,email:"customer@example.test",phone_normalized:"+15555550123",sms_consent_status:options.consent??"express"}],
  businesses:[{id:businessId,slug:"copper-state-bounce",email:"owner@example.test",owner_user_id:null}],
  customer_sms_consents:[{business_id:businessId,phone_e164:"+15555550123",status:options.ledger??"express"}],
  job_communication_events:(options.events??[]).map(event=>({...event,job_id:"job-a"})),
 };
 const reads:Array<{table:string;filters:Array<[string,unknown]>}>=[];
 const db={from(table:string){
  const filters:Array<[string,unknown]>=[];
  const result=()=>({data:options.failTable===table?null:(rows[table]??[]).filter(row=>filters.every(([key,value])=>row[key]===value)),error:options.failTable===table?{code:"fixture_error"}:null});
  const query={select(){return query;},eq(key:string,value:unknown){filters.push([key,value]);return query;},
   async maybeSingle(){const r=result();return {...r,data:r.data?.[0]??null};},
   then(resolve:(value:unknown)=>unknown){return Promise.resolve(result()).then(resolve);}};
  reads.push({table,filters});return query;
 }} as unknown as SupabaseClient;
 return {db,reads};
}

test("only tenant owners, admins and managers can recover",()=>{
 for(const role of ["owner","admin","manager"])assert.equal(canRecoverBookingCommunications(role),true);
 for(const role of ["staff","platform_admin",null,undefined])assert.equal(canRecoverBookingCommunications(role),false);
});
test("send requires a same-origin request and explicit valid selection",()=>{
 assert.equal(isRecoverySameOrigin(new Request("https://servonas.com/api",{headers:{origin:"https://servonas.com"}})),true);
 assert.equal(isRecoverySameOrigin(new Request("https://servonas.com/api",{headers:{origin:"https://evil.example"}})),false);
 assert.equal(isRecoverySameOrigin(new Request("https://servonas.com/api")),false);
 for(const body of [{},{action:"send",confirmBookingId:bookingId,kinds:["sms","sms"]},
  {action:"send",confirmBookingId:bookingId,kinds:["charge"]},{action:"send",confirmBookingId:"other",kinds:["sms"]}]){
  assert.throws(()=>parseRecoverySend(body,bookingId),BookingRecoveryError);
 }
 assert.deepEqual(parseRecoverySend({action:"send",confirmBookingId:bookingId,kinds:["sms"]},bookingId),["sms"]);
});
test("preview scopes booking, job and customer to the authorized tenant and omits contacts",async()=>{
 const {db,reads}=fixture();
 const snap=await readBookingCommunicationRecovery(db,businessId,bookingId);
 assert.deepEqual(snap.plan.map(p=>p.eligible),[true,true,true,true]);
 assert.equal(snap.jobNumber,158);assert.equal(snap.bookingNumber,188);
 for(const table of ["bookings","jobs","customers","customer_sms_consents"]){
  assert.ok(reads.find(r=>r.table===table)?.filters.some(([key,value])=>key==="business_id"&&value===businessId),table);
 }
 const preview=JSON.stringify(publicRecoveryPreview(snap));
 assert.doesNotMatch(preview,/example\.test|15555550123|amount_paid/);
 await assert.rejects(readBookingCommunicationRecovery(db,"tenant-b",bookingId),{status:404});
});
test("existing events of any status and revoked consent block dispatch",async()=>{
 const {db}=fixture({ledger:"opted_out",events:[{channel:"email",template_key:"payment_receipt",status:"failed",provider_message_id:null}]});
 const snap=await readBookingCommunicationRecovery(db,businessId,bookingId);
 assert.deepEqual(snap.plan.filter(p=>p.eligible).map(p=>p.kind),["customer_email","business_email"]);
 let sends=0;
 const deliver=async()=>{sends++;return [];};
 await assert.rejects(executeBookingCommunicationRecovery(snap,["customer_email","receipt"],deliver),{status:409});
 await assert.rejects(executeBookingCommunicationRecovery(snap,["sms"],deliver),{status:409});
 assert.equal(sends,0);
});
test("database errors and unpaid bookings fail closed",async()=>{
 await assert.rejects(readBookingCommunicationRecovery(fixture({failTable:"job_communication_events"}).db,businessId,bookingId),{status:503});
 const snap=await readBookingCommunicationRecovery(fixture({status:"cancelled"}).db,businessId,bookingId);
 assert.ok(snap.plan.every(p=>!p.eligible));
});
test("dispatch receives only explicitly selected eligible channels and verified IDs",async()=>{
 const snap=await readBookingCommunicationRecovery(fixture().db,businessId,bookingId);
 const calls:unknown[]=[];
 const result=await executeBookingCommunicationRecovery(snap,["receipt","sms"],async input=>{
  calls.push(input);return input.kinds.map(kind=>({kind,ok:true}));
 });
 assert.deepEqual(calls,[{businessId,bookingId,jobId:"job-a",businessSlug:"copper-state-bounce",kinds:["receipt","sms"]}]);
 assert.equal(result.length,2);
});

test("workspace authorization checks the authenticated user's membership in the requested tenant",async()=>{
 const {authorizeBookingRecoveryWorkspace}=await import("../lib/communications/bookingRecoveryWorkspace");
 const session=(userId:string|null,role:string|null,ownerId="owner-a")=>{
  const filters:Array<[string,string,unknown]>=[];
  const client={auth:{getUser:async()=>({data:{user:userId?{id:userId}:null},error:null})},
   from(table:string){
    const q={select(){return q;},eq(key:string,value:unknown){filters.push([table,key,value]);return q;},
     async maybeSingle(){return {data:table==="businesses"?{id:businessId,slug:"copper",owner_user_id:ownerId}:role?{role}:null,error:null};}};
    return q;
   }};
  return {filters,create:async()=>client} as unknown as {filters:typeof filters;create:Parameters<typeof authorizeBookingRecoveryWorkspace>[1]};
 };
 const missing=session(null,null);
 await assert.rejects(authorizeBookingRecoveryWorkspace("copper",missing.create),{status:401});
 const staff=session("staff-a","staff");
 await assert.rejects(authorizeBookingRecoveryWorkspace("copper",staff.create),{status:403});
 const manager=session("manager-a","manager");
 assert.equal((await authorizeBookingRecoveryWorkspace("copper",manager.create)).businessId,businessId);
 assert.ok(manager.filters.some(([table,key,value])=>table==="business_members"&&key==="business_id"&&value===businessId));
 assert.ok(manager.filters.some(([table,key,value])=>table==="business_members"&&key==="user_id"&&value==="manager-a"));
 assert.equal((await authorizeBookingRecoveryWorkspace("copper",session("owner-a",null).create)).actorId,"owner-a");
});

test("recovery route contains no payment or booking creation calls",async()=>{
 const {readFileSync}=await import("node:fs");
 const route=readFileSync(new URL("../app/api/workspace/[businessSlug]/bookings/[bookingId]/communication-recovery/route.ts",import.meta.url),"utf8");
 assert.match(route,/deliverPaidBookingCommunications/);
 assert.match(route,/BOOKING_COMMUNICATION_RECOVERY_ENABLED/);
 assert.doesNotMatch(route,/stripe|charge|createBooking|ensureRentalBookingJob/i);
});

test("branch previews are disabled for this review branch",async()=>{
 const {readFileSync}=await import("node:fs");
 const config=JSON.parse(readFileSync(new URL("../vercel.json",import.meta.url),"utf8"));
 assert.equal(config.git.deploymentEnabled["fix/authenticated-booking-communication-recovery"],false);
});
