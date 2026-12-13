import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=(file:string)=>readFileSync(new URL("../"+file,import.meta.url),"utf8");

test("mixed selection payload cannot fall through to the legacy payment path",()=>{
 const route=read("app/api/checkout/route.ts");
 const gate=route.indexOf("if (body.selections !== undefined)");
 assert.ok(gate>0&&gate<route.indexOf("const requestedItems"));
 assert.match(route.slice(gate,route.indexOf("const requestedItems")),/status:409/);
 assert.doesNotMatch(route,/reserve_mixed_package_booking/);
});

test("version 2 customer display uses package and direct snapshots while withholding self-service mutations",()=>{
 const page=read("app/manage-booking/[token]/page.tsx");
 assert.match(page,/resolveMixedBookingPresentation\(bundle\)/);
 assert.match(page,/<MixedBookingLines lines=\{mixed.lines\}/);
 assert.match(page,/eligible=\{bundle\?\.bundle_snapshot\?\.version!==2/);
 assert.match(page,/Contact the rental business for payment and booking changes/);
});
