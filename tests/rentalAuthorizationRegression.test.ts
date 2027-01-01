import test from "node:test";
import assert from "node:assert/strict";
import {loadBannerMatches} from "../lib/themedBannerEligibility.ts";
import {publicFixedPackage} from "../lib/publicRentalPackages.ts";

test("banner lookup scopes the catalog and compatibility links to the tenant", async()=>{
 const filters:[string,string][]=[];
 const query={
  select(){return query;},
  eq(column:string,value:string){filters.push([column,value]);return query;},
  or(){return query;},
  then(resolve:(value:unknown)=>unknown){return Promise.resolve(resolve({data:[],error:null}));}
 };
 const db={from(table:string){assert.equal(table,"rental_themed_banners");return query;}};
 assert.deepEqual(await loadBannerMatches(db,"tenant-a",["item"],"2027-01-01"),[]);
 for(const column of ["business_id","job_addon_catalog.business_id","rental_themed_banner_compatible_inventory.business_id"])
  assert.ok(filters.some(([key,value])=>key===column&&value==="tenant-a"));
});

test("public packages reject foreign tenant records and components",()=>{
 const inventory=[{id:"item",name:"Slide",category:null,daily_price_cents:1000,stock_quantity:2,allow_quantity:true}];
 const pkg={id:"pkg",name:"Party",description:null,image_url:null,business_id:"a",status:"published",
  customer_visible:true,weekday_price_cents:500,weekend_price_cents:600,rental_bundle_addons:[],
  rental_bundle_groups:[{id:"g",business_id:"a",selection_mode:"fixed" as const,min_selections:1,max_selections:1,
   rental_bundle_group_items:[{business_id:"a",inventory_item_id:"item",quantity:1,upgrade_price_cents:0}]}]};
 assert.ok(publicFixedPackage(pkg,"a",inventory));
 assert.equal(publicFixedPackage(pkg,"b",inventory),null);
 const foreign=structuredClone(pkg);
 foreign.rental_bundle_groups[0].rental_bundle_group_items[0].business_id="b";
 assert.equal(publicFixedPackage(foreign,"a",inventory),null);
});
