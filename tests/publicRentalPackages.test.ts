import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import type {SupabaseClient} from "@supabase/supabase-js";
import {loadPublicRentalPackages,publicFixedPackage,publicPackageSavings} from "../lib/publicRentalPackages.ts";

const tenant="tenant";
const group={id:"fixed",business_id:tenant,selection_mode:"fixed" as const,min_selections:2,max_selections:2,
 rental_bundle_group_items:[{business_id:tenant,inventory_item_id:"table",quantity:2,upgrade_price_cents:0},{business_id:tenant,inventory_item_id:"chair",quantity:12,upgrade_price_cents:0}]};
const row={id:"package",business_id:tenant,status:"published",customer_visible:true,name:"Seating for 12",description:null,image_url:null,
 weekday_price_cents:4500,weekend_price_cents:4800,rental_bundle_groups:[group],rental_bundle_addons:[],checkout_upsell_eligible:false};
const inventory=[
 {id:"table",name:"Folding table",category:"Furniture",daily_price_cents:1000,stock_quantity:10,allow_quantity:true},
 {id:"chair",name:"Folding chair",category:"Furniture",daily_price_cents:250,stock_quantity:60,allow_quantity:true},
];

test("fixed packages expose included quantities and accurate weekday and weekend prices",()=>{
 const pkg=publicFixedPackage(row,tenant,inventory)!;
 assert.deepEqual(pkg.card.components,[{name:"Folding table",quantity:2},{name:"Folding chair",quantity:12}]);
 assert.equal(pkg.card.category,"Furniture");
 assert.equal(pkg.card.individualValueCents,5000);
 assert.equal(pkg.priceForDate("2031-07-10"),4500);
 assert.equal(pkg.priceForDate("2031-07-11"),4800);
 assert.equal(publicPackageSavings(5000,4500),500);
 assert.equal(publicPackageSavings(5000,5100),0);
 assert.equal(pkg.card.imageUrl,null);
 assert.equal("checkout_upsell_eligible" in pkg.card,false);
 assert.equal("business_id" in pkg.card,false);
 assert.equal("inventoryItemId" in pkg.card.components[0],false);
});

test("private, foreign, inactive and unsupported choice-based packages fail closed",()=>{
 for(const invalid of [
  {...row,status:"draft"},{...row,status:"archived"},
  {...row,customer_visible:false,checkout_upsell_eligible:true},{...row,business_id:"other"},
  {...row,rental_bundle_groups:[{...group,selection_mode:"customer_selectable" as const}]},
  {...row,rental_bundle_groups:[{...group,rental_bundle_group_items:[{...group.rental_bundle_group_items[0],business_id:"other"}]}]},
 ])assert.equal(publicFixedPackage(invalid,tenant,inventory),null);
 assert.equal(publicFixedPackage(row,tenant,inventory.slice(0,1)),null);
});

function database(error?:{code:string;message:string}){
 const calls:string[]=[];
 const db={from(table:string){
  const query={then(resolve:(value:object)=>void){resolve(table==="rental_bundles"?{data:[row],error}:{data:inventory,error:null});}};
  for(const method of ["select","eq","order","limit","in"])
   Object.assign(query,{[method]:(...args:unknown[])=>{calls.push(JSON.stringify([table,method,...args]));return query;}});
  return query;
 }};
 return {db:db as unknown as SupabaseClient,calls};
}
test("public loader applies tenant, status, visibility, ordering and active inventory filters",async()=>{
 const {db,calls}=database();
 assert.equal((await loadPublicRentalPackages(db,tenant,"package")).length,1);
 for(const expected of [
  ["rental_bundles","eq","business_id",tenant],["rental_bundles","eq","status","published"],
  ["rental_bundles","eq","customer_visible",true],["rental_bundles","order","display_order"],
  ["rental_bundles","eq","id","package"],["inventory_items","eq","business_id",tenant],["inventory_items","eq","active",true],
 ])assert.ok(calls.includes(JSON.stringify(expected)));
});
test("missing package schema falls back while authorization and unexpected faults surface",async()=>{
 assert.deepEqual(await loadPublicRentalPackages(database({code:"42703",message:"column rental_bundles.customer_visible does not exist"}).db,tenant),[]);
 await assert.rejects(loadPublicRentalPackages(database({code:"42501",message:"permission denied for rental_bundles"}).db,tenant));
});

test("storefront mounts the cards and preview shares the read-only tenant availability path",()=>{
 const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
 const site=read("components/BusinessWebsite.tsx"),card=read("components/PublicRentalPackageCard.tsx");
 const catalog=read("components/BusinessRentalCatalog.tsx");
 const route=read("app/api/public-booking/[businessSlug]/package-availability/route.ts");
 assert.match(site,/packages=\{site.rentalPackages\}/);
 assert.match(card,/Included equipment/);
 assert.match(card,/business-site-rental-placeholder/);
 assert.match(card,/savings>0/);
 assert.match(card,/Unavailable for the selected period/);
 assert.match(catalog,/JSON.stringify\(\[pkg.id,start,end\]\)/);
 assert.match(route,/loadPublicRentalPackages\(db,settings.business_id,id\)/);
 assert.match(route,/previewMobileRentalAvailability\(db,settings.business_id/);
 assert.match(route,/preview.conflicts.length/);
 assert.doesNotMatch(route,/\.insert\(|\.update\(|\.rpc\(/);
});
