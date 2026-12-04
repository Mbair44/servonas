import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");
const inventory=read("app/app/[businessSlug]/rental-inventory/page.tsx"),legacy=read("app/app/[businessSlug]/marketing/bundles/page.tsx");
test("rental inventory owns URL-backed products and packages tabs",()=>{assert.match(inventory,/RentalPackageAdmin/);assert.match(inventory,/tab==="packages"/);assert.match(inventory,/Rental Products/);assert.match(inventory,/Rental Packages/);assert.match(inventory,/rental_bundles/);});
test("legacy bundles deep links redirect to the available inventory packages tab",()=>{assert.match(legacy,/requireWorkspace/);assert.match(legacy,/tab:"packages"/);assert.match(legacy,/rental-inventory/);assert.match(legacy,/q\.edit/);});
