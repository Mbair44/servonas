import test from "node:test";
import assert from "node:assert/strict";
import {electricalSnapshot,assessGenerator,optionalPositiveNumber,snapshotReminder,type DeviceSpec} from "../lib/electricalRequirements.ts";
import {isEligibleAddon,eligibleCustomerAddons} from "../lib/customerAddonEligibility.ts";
import {bannerMatches} from "../lib/themedBannerEligibility.ts";
import {mixedCartEquipment} from "../lib/mixedRentalCart.ts";
import {resolveRentalBundle} from "../lib/rentalBundleResolver.ts";

const device:DeviceSpec={count:1,voltage:120,amps:5,runningWatts:600,startingWatts:1200,startingAmps:10};
const items=[
 {id:"table",power_outlets_required:0},{id:"chair",power_outlets_required:0},
 {id:"one",profile:{state:"powered" as const,devices:[device]}},
 {id:"two",profile:{state:"powered" as const,devices:[{...device,count:2}]}},
 {id:"legacy",power_outlets_required:null}
];
const equipment=(...ids:string[])=>ids.map(inventoryItemId=>({inventoryItemId,quantity:1}));
const generator={running_watts:3000,surge_watts:5000,voltage:120,circuits:[{voltage:120,amps:20,outlets:4,surgeAmps:40}]};

test("furniture and furniture packages have no power requirements",()=>{
 for(const ids of [["table"],["chair"],["table","chair"]]){
  const s=electricalSnapshot(items,equipment(...ids));
  assert.equal(s.state,"nonpowered");assert.equal(snapshotReminder(s),"");
 }
});
test("fixed packages, mixed carts and quantities use resolved equipment",()=>{
 const bundle=resolveRentalBundle({bundle:{id:"pkg",weekday_price_cents:100,weekend_price_cents:100,allow_promotional_discounts:false},
  groups:[{id:"group",selection_mode:"fixed",min_selections:1,max_selections:1,items:[{inventory_item_id:"two",quantity:2,upgrade_price_cents:0}]}],
  addons:[],selectedGroupItems:{},selectedAddonItems:[],rentalDate:"2026-12-25"});
 const cart=mixedCartEquipment([{kind:"package",id:"pkg",quantity:2},{kind:"rental",id:"one",quantity:3},{kind:"rental",id:"table",quantity:1}],new Map([["pkg",bundle.items]]));
 const s=electricalSnapshot(items,cart);
 assert.equal(s.deviceCount,11);assert.equal(s.state,"powered");
 assert.equal(electricalSnapshot(items,equipment("one")).deviceCount,1);
 assert.equal(electricalSnapshot(items,equipment("two")).deviceCount,2);
});
test("unknown and blank configuration remain unknown",()=>{
 assert.equal(optionalPositiveNumber(""),null);assert.equal(optionalPositiveNumber(null),null);
 assert.throws(()=>optionalPositiveNumber("0"));
 const s=electricalSnapshot(items,equipment("legacy","table"));
 assert.equal(s.state,"unknown");assert.equal(s.officeReview,true);
 assert.match(snapshotReminder(s),/office/i);
});
test("not-sure answers require visible office review even for known powered equipment",()=>{
 const s=electricalSnapshot([{id:"one",profile:{state:"powered",devices:[device]}}],equipment("one"),false,"unsure");
 assert.equal(s.officeReview,true);
 assert.match(snapshotReminder(s),/office will confirm/i);
});
test("generator capacity considers startup, voltage, circuits and quantities",()=>{
 const s=electricalSnapshot(items,equipment("two"),true);
 assert.equal(assessGenerator(s,generator,1),"sufficient");
 assert.equal(assessGenerator(s,{...generator,surge_watts:2000},1),"insufficient");
 assert.equal(assessGenerator(s,{...generator,voltage:240},1),"insufficient");
 assert.equal(assessGenerator(s,{...generator,circuits:[]},1),"unknown");
 assert.equal(assessGenerator(s,null,1),"unknown");
 assert.equal(assessGenerator(s,generator,2),"sufficient");
 assert.match(snapshotReminder(s),/office/i);
 assert.equal(snapshotReminder({...s,assessment:"sufficient",approval:{userId:"approved"}}),"");
});
test("global add-ons remain eligible but generator requires a known powered item",()=>{
 const global={id:"global"},gen={id:"gen",is_power_generator:true};
 assert.equal(isEligibleAddon(global,["table"],[],[],"nonpowered"),true);
 assert.equal(isEligibleAddon(gen,["table"],[],[],"nonpowered"),false);
 assert.equal(isEligibleAddon(gen,["legacy"],[],[],"unknown"),false);
 assert.equal(isEligibleAddon(gen,["one"],[],[],"powered"),true);
 const restricted={id:"banner",compatibility_required:true};
 const links=[{addon_id:"banner",inventory_item_id:"one"}];
 assert.equal(isEligibleAddon(restricted,["table"],[],links,"nonpowered"),false);
 assert.equal(isEligibleAddon(restricted,["one"],[],links,"powered"),true);
 assert.equal(isEligibleAddon(restricted,["one","table"],[],[],"powered"),false);
});
test("banner mappings preserve multiple compatible items and nullable dates",()=>{
 const rows=[{id:"b",available_from:null,available_until:"2026-12-31",
  job_addon_catalog:{id:"banner-catalog",name:"Banner",public_description:"Public",description:"Internal",is_active:true,customer_visible:true,visibility:"public_future",default_unit_price_cents:100},
  rental_themed_banner_compatible_inventory:[{inventory_item_id:"one"},{inventory_item_id:"two"}]}];
 assert.deepEqual(bannerMatches(rows,["one","two"],"2026-12-25").map(b=>b.inventoryItemId),["one","two"]);
 assert.equal(bannerMatches(rows,["table"],"2026-12-25").length,0);
 assert.equal(bannerMatches(rows,["one"],"2027-01-01").length,0);
 assert.equal(bannerMatches(rows,["one"],"2026-12-25")[0].description,"Public");
});
test("catalog lookup fails closed on compatibility query errors",async()=>{
 const db={from(table:string){let result:unknown;const query={
  select(){return query},eq(){return query},in(){return query},
  then(resolve:(v:unknown)=>unknown){result=table==="job_addon_catalog"?{data:[{id:"a",visibility:"public_future",customer_visible:true,compatibility_required:true}]}:{data:null,error:{message:"unavailable"}};return Promise.resolve(resolve(result));}
 };return query;}};
 assert.deepEqual(await eligibleCustomerAddons(db,{businessId:"tenant",rentalItemIds:["one"],date:"2026-12-25",startTime:"10:00",endTime:"12:00",powerState:"powered"}),[]);
});
test("accepted snapshots preserve device specifications after product edits",()=>{
 const profile={state:"powered" as const,devices:[{...device}],customer_instructions:"Use the agreed circuit.",internal_instructions:"Inspect equipment."};
 const s=electricalSnapshot([{id:"one",profile}],equipment("one"));
 profile.devices[0].runningWatts=9999;
 assert.equal(s.items[0].devices[0].runningWatts,600);
 assert.equal(snapshotReminder(s),"Use the agreed circuit.");
 assert.doesNotMatch(snapshotReminder(s),/Inspect equipment/);
});
test("mixed unknown equipment prevents generator approval",()=>{
 const s=electricalSnapshot(items,equipment("one","legacy"),true);
 assert.equal(assessGenerator(s,generator,1),"unknown");
 assert.equal(s.officeReview,true);
});
test("circuit and outlet limits cannot establish sufficient coverage",()=>{
 const s=electricalSnapshot(items,equipment("two"),true);
 assert.equal(assessGenerator(s,{...generator,circuits:[{voltage:120,amps:20,outlets:1,surgeAmps:40}]},1),"insufficient");
 assert.equal(assessGenerator(s,{...generator,circuits:[{voltage:120,amps:6,outlets:4,surgeAmps:40}]},1),"unknown");
});
