import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {packagePreviewSchedule,summarizePackageAvailability} from "../lib/packageAvailability.ts";

test("component counts determine theoretical capacity and limiting equipment",()=>{
 const tables={inventoryItemId:"tables",name:"Tables",required:2,stock:10,available:8};
 const chairs={inventoryItemId:"chairs",name:"Chairs",required:12,stock:60,available:30};
 assert.deepEqual(summarizePackageAvailability([tables,chairs]),{capacity:5,available:2,limiting:["Chairs"]});
 assert.equal(summarizePackageAvailability([tables,{...chairs,available:0}]).available,0);
 assert.deepEqual(summarizePackageAvailability([{...tables,available:4},chairs]).limiting,["Tables","Chairs"]);
});

test("rental preview rejects invalid calendar dates and reversed or excessive windows",()=>{
 assert.equal(packagePreviewSchedule("2030-02-01T10:00","2030-02-01T14:00").pickupTime,"14:00");
 for(const [start,end] of [["2030-02-30T10:00","2030-03-03T10:00"],["2030-02-01T10:00","2030-02-01T09:00"],["2030-02-01T10:00","2030-05-01T10:00"]])assert.throws(()=>packagePreviewSchedule(start,end));
});

const read=(file:string)=>readFileSync(new URL("../"+file,import.meta.url),"utf8");
test("preview uses tenant-authorized read-only reservations, buffered overlap, maintenance and expiring holds",()=>{
 const action=read("app/app/[businessSlug]/rental-inventory/packageAvailability.ts");
 const readPath=read("lib/mobileRentalPreview.ts").split("export async function previewMobileRentalAvailability")[1].split("async function verifiedDelivery")[0];
 assert.match(action,/canManageBusiness\(role\)/);
 assert.match(action,/previewMobileRentalAvailability\(db,business.id/);
 assert.match(readPath,/booking_amendments.expires_at/);
 assert.match(readPath,/blockedResources.has/);
 assert.match(readPath,/required.get\(resource.inventoryItemId\)/);
 assert.match(readPath,/start<overlapEnd&&end>overlapStart/);
 assert.match(readPath,/eq\("business_id",businessId\)/);
 assert.doesNotMatch(readPath,/\.insert\(|\.update\(|\.delete\(/);
});

test("changing components or dates invalidates results without resetting the editor",()=>{
 assert.match(read("components/RentalPackageEditor.tsx"),/<RentalPackageAvailability key=\{JSON.stringify\(numericRows\)\} slug=\{slug\} rows=\{numericRows\}/);
 const preview=read("components/RentalPackageAvailability.tsx");
 assert.match(preview,/revision.current\+\+/);
 assert.match(preview,/request===revision.current/);
 assert.doesNotMatch(preview,/router|setImageUrl|mutateBundle/);
});
