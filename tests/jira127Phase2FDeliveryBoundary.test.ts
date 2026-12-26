import test from "node:test";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import assert from "node:assert/strict";
import {assessDeliveryChange,reviewDeliveryChange,saveOperationalDeliveryChange} from "../lib/bookingManage/deliveryChangeAssessment";
import {legacyBookingAmendmentsAllowed,legacyAmendmentUnavailable} from "../lib/bookingManage/legacyAmendmentPolicy";

const address={line1:"10 Main",city:"Mesa",state:"AZ",postalCode:"85201"};
const booking={id:"booking",business_id:"tenant",job_id:null,status:"confirmed",updated_at:"2030-01-01T00:00:00Z",
 delivery_fee_cents:1000,delivery_rule_snapshot:{taxCents:0},tax_snapshot:{settings:{taxEnabled:false}},
 final_payment_authorized_at:null};
const resolve=async()=>({destination:{streetAddress:address.line1,unit:"",city:address.city,state:address.state,
 postalCode:address.postalCode,country:"US",formattedAddress:"",latitude:0,longitude:0},
 quote:{feeCents:1000,taxCents:0,eligible:true,snapshot:{rule:{}}}}) as any;
function database(row:any=booking) {
 const writes:unknown[]=[];
 const db={from:(table:string)=>{
  let updating=false;
  const query:any={select:()=>query,eq:()=>query,is:()=>query,not:()=>query,
   update:(value:unknown)=>{updating=true;writes.push(value);return query;},
   maybeSingle:async()=>({data:updating?{id:"booking",balance_due_cents:3000}:table==="bookings"?row:null,error:null})};
  return query;
 }};
 return {db,writes};
}
test("operational address review binds revision and unchanged financial terms",async()=>{
 const {db,writes}=database();
 const {assessment}=await reviewDeliveryChange(db,"tenant","booking",address,resolve);
 assert.equal(assessment.disposition,"operational_confirmation");
 assert.equal(writes.length,0);
 await saveOperationalDeliveryChange(db,"tenant","booking",address,assessment.reviewHash,resolve);
 assert.equal(writes.length,1);
 const update=writes[0] as Record<string,unknown>;
 assert.equal(update.delivery_address,"10 Main");
 assert.equal(update.delivery_city,"Mesa");
 assert.equal(update.total_cents,undefined);
 assert.equal(update.balance_due_cents,undefined);
});
test("financial, tax, consent and linked-job changes cannot use operational save",async()=>{
 for(const row of [
  {...booking,delivery_fee_cents:900},
  {...booking,tax_snapshot:{settings:{taxEnabled:true}}},
  {...booking,final_payment_authorized_at:"2030-01-01"},
  {...booking,job_id:"job"}
 ]) {
  const {db,writes}=database(row);
  const {assessment}=await reviewDeliveryChange(db,"tenant","booking",address,resolve);
  await assert.rejects(()=>saveOperationalDeliveryChange(db,"tenant","booking",address,assessment.reviewHash,resolve),/amendment review/);
  assert.equal(writes.length,0);
 }
 assert.equal(assessDeliveryChange(booking,{...address,line2:"Suite 2"},{feeCents:1000,taxCents:0}).disposition,"amendment_review");
});
test("stale review cannot write",async()=>{
 const first=await reviewDeliveryChange(database().db,"tenant","booking",address,resolve);
 const {db,writes}=database({...booking,updated_at:"2030-01-02T00:00:00Z"});
 await assert.rejects(()=>saveOperationalDeliveryChange(db,"tenant","booking",address,first.assessment.reviewHash,resolve),/changed/);
 assert.equal(writes.length,0);
});
test("legacy financial staging remains disabled",()=>{
 assert.equal(legacyBookingAmendmentsAllowed(),false);
 assert.throws(legacyAmendmentUnavailable,/contact the business/);
});

test("legacy staging and paid application fail before database or provider effects",async()=>{
 const source=readFileSync("lib/bookingManage/stagedAmendments.ts","utf8");
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports:Record<string,any>={};
 runInNewContext(code,{exports,require:(name:string)=>name==="./legacyAmendmentPolicy"?{
  legacyBookingAmendmentsAllowed:()=>false,legacyAmendmentUnavailable:()=>{throw Error("Please contact the business");}
 }: {},Error});
 const db=new Proxy({}, {get:()=>{throw Error("Unexpected database access");}});
 await assert.rejects(()=>exports.stageBookingItemAmendment(db,{}),/contact the business/);
 const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:{status:"pending_payment"},error:null})};
 await assert.rejects(()=>exports.applyPaidBookingItemAmendment({from:()=>query},{}),/contact the business/);
 query.maybeSingle=async()=>({data:{status:"applied"},error:null});
 const duplicate=await exports.applyPaidBookingItemAmendment({from:()=>query},{});
 assert.equal(duplicate.duplicate,true);
});

test("linked invoice and mixed bookings can review quotes without operational writes",async()=>{
 for(const table of ["invoices","mixed_checkout_payment_state","booking_bundle_selections"]){
  const writes:unknown[]=[];
  const db={from:(name:string)=>{
   const q:any={select:()=>q,eq:()=>q,is:()=>q,not:()=>q,
    update:(value:unknown)=>{writes.push(value);return q;},
    maybeSingle:async()=>({data:name==="bookings"?{...booking,job_id:"job"}:
     name===table?(name==="booking_bundle_selections"?{bundle_snapshot:{version:2}}:{id:"fixture"}):null,error:null})};
   return q;
  }};
  const result=await reviewDeliveryChange(db,"tenant","booking",address,resolve);
  assert.equal(result.assessment.disposition,"amendment_review");
  await assert.rejects(()=>saveOperationalDeliveryChange(db,"tenant","booking",address,result.assessment.reviewHash,resolve),/amendment review/);
  assert.deepEqual(writes,[]);
 }
});
