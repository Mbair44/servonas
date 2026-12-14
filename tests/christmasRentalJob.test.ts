import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";

test("Christmas rental job schedules delivery Dec 23 and pickup Dec 26",async()=>{
 const writes:any[]=[];
 const booking={id:"christmas-booking",business_id:"tenant",customer_id:"customer",event_start_time:"09:00",event_end_time:"23:59",rental_ends_at:"2026-12-27T06:59:00Z",delivery_address:"123 Main",subtotal_cents:18500,total_cents:18500,bookings_items:[{rental_date:"2026-12-23",quantity:1,item_name_snapshot:"White Castle",inventory_items:{name:"White Castle"}}]};
 const db={from(table:string){const q:any={};let inserted=false;for(const method of ["select","eq","is","limit","maybeSingle","single","update"])q[method]=()=>q;q.insert=(value:unknown)=>{writes.push(value);inserted=true;return q;};q.then=(resolve:any)=>resolve({data:table==="bookings"?booking:table==="businesses"?{timezone:"America/Phoenix"}:table==="service_locations"?{id:"location"}:inserted?{id:"job"}:null,error:null});return q;}};
 const exports:any={};
 const source=readFileSync(new URL("../lib/rentalBookingJob.ts",import.meta.url),"utf8");
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,process:{env:{}},require:()=>({resolveMixedBookingPresentation:()=>null,rentalLineDescription:()=>null,dateInTimeZone:()=>"2026-12-26",zonedDateTimeToUtc:(date:string,time:string)=>new Date(`${date}T${time}:00Z`)})});
 await exports.ensureRentalBookingJob(db,"christmas-booking");
 assert.equal(writes[0].starts_at,"2026-12-23T09:00:00.000Z");
 assert.equal(writes[0].ends_at,"2026-12-26T23:59:00.000Z");
});
