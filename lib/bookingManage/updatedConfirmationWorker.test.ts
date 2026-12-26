import test from "node:test";
import assert from "node:assert/strict";
import {processUpdatedConfirmation} from "./updatedConfirmationWorker";

function fixture(){
 const snapshot={customerId:"c",bookingNumber:182,subtotalCents:10000,discountCents:1000,deliveryCents:0,taxCents:720,
  totalCents:9720,paidCents:2000,balanceCents:7720,items:[{id:"item",name:"Table",quantity:2}],
  pricingSnapshot:{settings:{displayMode:"exclusive"},lines:[
   {id:"item",amountCents:9000,discountCents:1000,taxCents:720},
   {id:"delivery",amountCents:0,discountCents:0,taxCents:0}]}};
 const tables:Record<string,any[]>={
  booking_amendment_confirmation_outbox:[{id:"event",business_id:"b",booking_id:"booking",revision_id:"r",state:"pending",snapshot}],
  bookings:[{id:"booking",business_id:"b",customer_id:"c",status:"confirmed",total_cents:9720,
   amount_paid_cents:2000,balance_due_cents:7720,tax_cents:720,discount_cents:1000}],
  booking_amendment_revision_events:[{business_id:"b",booking_id:"booking",revision_id:"r",to_status:"committed"}],
  customers:[{id:"c",business_id:"b",is_active:true,preferred_contact_method:"email",email:"synthetic@example.invalid"}]
 };
 const db={from(table:string){
  let changes:Record<string,unknown>|null=null;const filters:Array<[string,unknown]>=[];
  const q={update(v:Record<string,unknown>){changes=v;return q;},eq(k:string,v:unknown){filters.push([k,v]);return q;},
   select(){return q;},order(){return q;},limit(){return q;},async maybeSingle(){
    const row=tables[table].find(r=>filters.every(([k,v])=>r[k]===v));
    if(row&&changes)Object.assign(row,changes);
    return {data:row??null,error:null};
   },then(resolve:(v:unknown)=>void){const row=tables[table].find(r=>filters.every(([k,v])=>r[k]===v));
    if(row&&changes)Object.assign(row,changes);resolve({data:row??null,error:null});}};
  return q;
 }};
 return {db,tables};
}
test("confirmation worker claims once, suppresses stale evidence and never retries uncertain delivery",async()=>{
 const f=fixture();let sends=0;
 const deps={site:"https://example.invalid",issueLink:async()=> "synthetic-token",
  deliver:async(message:{text:string})=>{sends++;assert.match(message.text,/Table/);assert.match(message.text,/77.20/);}};
 assert.equal(await processUpdatedConfirmation(f.db,"b","event",deps),"sent");
 assert.equal(await processUpdatedConfirmation(f.db,"b","event",deps),"not_claimed");assert.equal(sends,1);
 const stale=fixture();stale.tables.bookings[0].balance_due_cents=0;
 assert.equal(await processUpdatedConfirmation(stale.db,"b","event",deps),"suppressed");
 const uncertain=fixture();
 assert.equal(await processUpdatedConfirmation(uncertain.db,"b","event",{...deps,deliver:async()=>{throw Error("timeout");}}),"uncertain");
 assert.equal(await processUpdatedConfirmation(uncertain.db,"b","event",deps),"not_claimed");
});
