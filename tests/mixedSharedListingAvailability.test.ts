import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as bookingTime from "../lib/bookingTime.ts";
import * as sharedInventory from "../lib/rentalSharedInventory.ts";
import {validateRentalSchedule} from "../packages/shared/src/rental-schedule.ts";
import type {previewMobileRentalAvailability as Preview} from "../lib/mobileRentalPreview.ts";

const listing=(id:string,stock_quantity:number)=>({id,name:id,stock_quantity,allow_quantity:true,active:true});
const mappings=[
 {listing_inventory_item_id:"tables",resource_inventory_item_id:"tables",quantity_required:1},
 {listing_inventory_item_id:"set",resource_inventory_item_id:"tables",quantity_required:2},
];
const schedule={eventDate:"2033-07-12",pickupDate:"2033-07-12",eventStartTime:"09:00",pickupTime:"17:00"};
const items=[{inventoryItemId:"tables",quantity:4},{inventoryItemId:"set",quantity:2}];

function fixture({held=false,mapped=true}={}){
 const source=readFileSync(new URL("../lib/mobileRentalPreview.ts",import.meta.url),"utf8");
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const modules:Record<string,unknown>={"./bookingTime.ts":bookingTime,"./rentalSharedInventory.ts":sharedInventory,"@servonas/shared":{validateRentalSchedule}};
 const exports={} as {previewMobileRentalAvailability:typeof Preview};
 runInNewContext(code,{exports,require:(name:string)=>modules[name]??{},console});
 const filters:unknown[][]=[];
 const row={resource_inventory_item_id:"tables",quantity:2,rental_starts_at:"2033-07-12T06:45:00.000Z",rental_ends_at:"2033-07-12T07:30:00.000Z"};
 const db={from(table:string){
  let data:unknown=({
   businesses:{id:"tenant",timezone:"America/Phoenix",industry_profile:"party_rental"},
   booking_settings:{timezone:"America/Phoenix",buffer_minutes:60,minimum_notice_hours:0,maximum_days_ahead:5000,standard_rental_hours:24,allow_multi_day_rentals:true,max_rental_days:null},
   booking_availability:[{weekday:bookingTime.weekdayForDate(schedule.eventDate),start_time:"08:00",end_time:"18:00"}],
   rental_listing_inventory_requirements:mapped?mappings:mappings.slice(0,1),
   booking_blackouts:[],booking_inventory_reservations:[row],blocked_dates:[],
   booking_amendment_inventory_holds:held?[{...row,quantity:1}]:[],
  } as Record<string,unknown>)[table];
  const result=()=>({data,error:null});
  const query={
   select(){return query;},eq(){return query;},gte(){return query;},lte(){return query;},
   in(field:string,ids:string[]){
    if(table==="inventory_items"&&field==="id")data=[listing("tables",10),listing("set",5)].filter(item=>ids.includes(item.id));
    return query;
   },
   lt(...args:unknown[]){filters.push([table,"lt",...args]);return query;},
   gt(...args:unknown[]){filters.push([table,"gt",...args]);return query;},
   maybeSingle:result,
   then(resolve:(value:ReturnType<typeof result>)=>void){resolve(result());},
  };
  return query;
 }};
 return {filters,preview:(packagePreview=true)=>exports.previewMobileRentalAvailability(db as unknown as Parameters<typeof Preview>[0],"tenant",{items,schedule},packagePreview)};
}

test("package preview aggregates aliases and uses the buffered calendar-day window",async()=>{
 const {preview,filters}=fixture();
 const result=await preview();
 assert.equal(result.conflicts.length,0);
 assert.equal(result.packageResources?.length,1);
 assert.equal(result.packageResources?.[0].required,8);
 assert.equal(result.packageResources?.[0].available,8);
 assert.ok(filters.some(row=>row.join("|")==="booking_inventory_reservations|gt|rental_ends_at|2033-07-12T06:00:00.000Z"));
 assert.ok(filters.some(row=>row.join("|")==="booking_inventory_reservations|lt|rental_starts_at|2033-07-13T07:59:00.000Z"));
});

test("package preview honors exclusive holds and rejects unmapped equipment",async()=>{
 assert.equal((await fixture({held:true}).preview()).packageResources?.[0].available,0);
 await assert.rejects(fixture({mapped:false}).preview(),/missing configured equipment/);
 assert.ok((await fixture().preview(false)).conflicts.some(conflict=>/cannot be booked together/.test(conflict.message)));
});
