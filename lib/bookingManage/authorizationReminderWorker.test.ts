import test from "node:test";
import assert from "node:assert/strict";
import {canDeliverAuthorizationReminder} from "./authorizationReminderWorker";
const time="2030-01-01T12:00:00Z";
const input={
 event:{state:"claimed",business_id:"t",booking_id:"b",authorization_id:"a",rule:"after_24_hours"},
 settings:{business_id:"t",enabled:true,approved_at:time,approved_by:"owner",rules:["after_24_hours"]},
 authorization:{id:"a",business_id:"t",booking_id:"b",customer_id:"c",status:"requested",expires_at:"2030-01-03T00:00:00Z",
  booking_revision:time,terms_version:"jira136_v1",currency:"USD",total_cents:1000,paid_cents:200,amount_cents:800},
 booking:{id:"b",business_id:"t",customer_id:"c",status:"confirmed",updated_at:time,payment_reconciliation_status:"clear",
  total_cents:1000,amount_paid_cents:200,balance_due_cents:800,final_payment_authorized_at:null},
 projection:"partially_paid",now:Date.parse(time)
};
test("only approved current requests with reconciled balances can be reminded",()=>{
 assert.equal(canDeliverAuthorizationReminder(input),true);
 for(const change of [
  {settings:{...input.settings,enabled:false}},{settings:{...input.settings,approved_at:null}},
  {event:{...input.event,state:"sent"}},{event:{...input.event,business_id:"other"}},
  {authorization:{...input.authorization,status:"authorized"}},
  {authorization:{...input.authorization,expires_at:time}},
  {booking:{...input.booking,status:"canceled"}},{booking:{...input.booking,balance_due_cents:0}},
  {booking:{...input.booking,updated_at:"2030-01-02T00:00:00Z"}},
  {booking:{...input.booking,final_payment_authorized_at:time}},{projection:null}
 ])assert.equal(canDeliverAuthorizationReminder({...input,...change}),false);
});

test("post-rental reminders require a completed rental past its end",()=>{
 const event={...input.event,rule:"after_rental"},settings={...input.settings,rules:["after_rental"]};
 assert.equal(canDeliverAuthorizationReminder({...input,event,settings}),false);
 const booking={...input.booking,status:"completed",rental_ends_at:"2030-01-01T11:00:00Z"};
 assert.equal(canDeliverAuthorizationReminder({...input,event,settings,booking}),true);
 assert.equal(canDeliverAuthorizationReminder({...input,event,settings,booking:{...booking,rental_ends_at:"2030-01-02T00:00:00Z"}}),false);
});

import {processAuthorizationReminder} from "./authorizationReminderWorker";
function fakeWorker(){
 const rows:Record<string,any>={
  booking_authorization_reminder_events:{...input.event,id:"event",state:"pending"},
  booking_authorization_reminder_settings:{...input.settings},
  booking_payment_authorizations:{...input.authorization},
  bookings:{...input.booking},
  businesses:{id:"t",slug:"fixture"}
 };
 let sends=0,links=0,notices=0;
 const db={
  rpc:async()=>({data:input.projection,error:null}),
  from:(table:string)=>{
   let patch:Record<string,unknown>|null=null;
   const filters:Array<[string,unknown]>=[];
   const q:any={
    select:()=>q,eq:(key:string,value:unknown)=>{filters.push([key,value]);return q;},
    update:(value:Record<string,unknown>)=>{patch=value;return q;},
    upsert:async()=>{notices++;return {error:null};},
    then:(resolve:(v:unknown)=>void)=>{const row=rows[table];
     if(row&&!filters.some(([k,v])=>row[k]!==v)&&patch)Object.assign(row,patch);
     resolve({error:null});},
    maybeSingle:async()=>{
     const row=rows[table];
     if(!row||filters.some(([k,v])=>row[k]!==v))return {data:null,error:null};
     if(patch)Object.assign(row,patch);
     return {data:{...row},error:null};
    }
   };
   return q;
  }
 };
 const deps:any={db,site:"https://example.test",enabled:()=>true,
  issueLink:async()=>{links++;return "synthetic-token";},
  deliver:async(x:any)=>{sends++;return {status:"fixture",outcome:await x.revalidate()?"sent":"suppressed"};}};
 return {rows,deps,counts:()=>({sends,links,notices})};
}
test("worker claims once and suppresses a request revoked before delivery",async()=>{
 // Use future dates relative to the real worker clock.
 const f=fakeWorker();
 f.rows.booking_payment_authorizations.expires_at="2099-01-01T00:00:00Z";
 const original=f.deps.deliver;
 f.deps.deliver=async(x:any)=>{f.rows.booking_payment_authorizations.status="revoked";return original(x);};
 assert.equal(await processAuthorizationReminder("t","event",f.deps),"suppressed");
 assert.equal(await processAuthorizationReminder("t","event",f.deps),"not_claimed");
 assert.deepEqual(f.counts(),{sends:1,links:1,notices:0});
});
test("uncertain delivery is retained without an automatic retry",async()=>{
 const f=fakeWorker();
 f.rows.booking_payment_authorizations.expires_at="2099-01-01T00:00:00Z";
 f.deps.deliver=async()=>{throw new Error("synthetic timeout");};
 assert.equal(await processAuthorizationReminder("t","event",f.deps),"uncertain");
 assert.equal(await processAuthorizationReminder("t","event",f.deps),"not_claimed");
});
test("disabled worker does not claim or send",async()=>{
 const f=fakeWorker();f.deps.enabled=()=>false;
 assert.equal(await processAuthorizationReminder("t","event",f.deps),"disabled");
 assert.deepEqual(f.counts(),{sends:0,links:0,notices:0});
});
