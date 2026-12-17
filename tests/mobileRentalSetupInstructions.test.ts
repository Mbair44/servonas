import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {mobileRentalSetupInstructions} from "../lib/mobileRentalSetupInstructions";

const table="39000000-0000-4000-8000-000000000001";
const items=[{inventory_item_id:table,item_name_snapshot:"Folding table",inventory_items:null}];
const setup=(selected:boolean)=>({setupService:{version:2,serviceId:"rental_setup_service",offered:true,eligible:true,selected,name:"Setup and teardown",description:"Place tables for the event",feeCents:selected?1500:0,selectedProducts:selected?[{inventoryItemId:table,quantity:4,unitRateCents:300}]:[]}});

test("technician instructions reflect committed setup additions and removals without prices",()=>{
 const added=mobileRentalSetupInstructions(setup(true),items);
 assert.deepEqual(added,{required:true,name:"Setup and teardown",description:"Place tables for the event",equipment:[{inventoryItemId:table,name:"Folding table",quantity:4}]});
 assert.equal(JSON.stringify(added).includes("feeCents"),false);
 assert.equal(JSON.stringify(added).includes("unitRateCents"),false);
 const removed=mobileRentalSetupInstructions(setup(false),items);
 assert.deepEqual(removed?.equipment,[]);
 assert.equal(removed?.required,false);
});

test("mobile setup is loaded only after assigned-job authorization and stays tenant scoped",()=>{
 const route=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts",import.meta.url),"utf8");
 const authorization=route.indexOf("requireMobileJobAssignment(context,businessId,jobId)");
 const setupRead=route.indexOf('setupDb.from("bookings")');
 assert.ok(authorization>=0&&setupRead>authorization);
 assert.match(route,/from\("bookings"\).*?eq\("business_id",businessId\).*?eq\("job_id",jobId\)/);
 assert.match(route,/from\("booking_items"\).*?eq\("business_id",businessId\).*?eq\("booking_id",setupBooking.id\)/);
 const contract=readFileSync(new URL("../packages/shared/src/mobile-api/contracts.ts",import.meta.url),"utf8");
 const field=contract.match(/rentalSetup: z\.object\(\{[^\n]+/);
 assert.ok(field);
 assert.doesNotMatch(field[0],/fee|tax|amount|balance|price/i);
});
