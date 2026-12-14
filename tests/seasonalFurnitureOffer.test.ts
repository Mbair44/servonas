import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import type {SupabaseClient} from "@supabase/supabase-js";
import {publicFixedPackage} from "../lib/publicRentalPackages.ts";
import {eligibleSeasonalFurniturePackages,loadSeasonalFurnitureOffer,seasonalPackagePrice} from "../lib/seasonalFurnitureOffer.ts";
import {issueMixedCheckoutIdentity} from "../lib/mixedCheckoutIdentity.ts";

const tenant="tenant";
const inventory=[
 {id:"table",name:"Table",category:"Tables",daily_price_cents:1000,stock_quantity:30,allow_quantity:true},
 {id:"chair",name:"Chair",category:"Chairs",daily_price_cents:200,stock_quantity:150,allow_quantity:true},
 {id:"bounce",name:"Bounce",category:"Inflatables",daily_price_cents:5000,stock_quantity:2,allow_quantity:true},
];
function packageFor(id:string,parts:Array<{inventory_item_id:string;quantity:number}>,status="published",businessId=tenant){
 return publicFixedPackage({id,business_id:businessId,status,customer_visible:true,name:id,description:"Package",image_url:"/package.jpg",weekday_price_cents:8500,weekend_price_cents:9000,rental_bundle_addons:[],rental_bundle_groups:[{id:"group",business_id:tenant,selection_mode:"fixed",min_selections:parts.length,max_selections:parts.length,rental_bundle_group_items:parts.map(part=>({...part,business_id:tenant,upgrade_price_cents:0}))}]},tenant,inventory);
}
const offer={id:"offer",code:"christmas",businessId:tenant,deliveryDate:"2026-12-23",pickupDate:"2026-12-26",pricingDate:"2026-12-25",bookingClosesOn:"2026-12-22",includedDays:4};
const rules={standardRentalHours:24,allowMultiDay:true,additionalDayPricingType:"percentage_discount" as const,additionalDayDiscountPercent:50,additionalDayFlatRateCents:null,maxRentalDays:null};

test("published furniture packages with mixed table and chair components remain eligible",()=>{
 const seating=packageFor("seating-for-120",[{inventory_item_id:"table",quantity:15},{inventory_item_id:"chair",quantity:120}]);
 const bounce=packageFor("bounce",[{inventory_item_id:"bounce",quantity:1}]);
 assert.ok(seating);
 assert.deepEqual(eligibleSeasonalFurniturePackages([seating!,bounce!],inventory).map(pkg=>pkg.card.id),["seating-for-120"]);
 assert.equal(packageFor("draft",[{inventory_item_id:"table",quantity:1}],"draft"),null);
 assert.equal(packageFor("archived",[{inventory_item_id:"table",quantity:1}],"archived"),null);
 assert.equal(packageFor("foreign",[{inventory_item_id:"table",quantity:1}],"published","foreign"),null);
 assert.equal(packageFor("inactive",[{inventory_item_id:"missing",quantity:1}]),null);
 assert.equal(packageFor("invalid",[{inventory_item_id:"chair",quantity:151}]),null);
});

test("December 25 package price covers the included four days; extra days use existing policy",()=>{
 const seating=packageFor("seating",[{inventory_item_id:"table",quantity:2},{inventory_item_id:"chair",quantity:24}])!;
 assert.deepEqual(seasonalPackagePrice(seating,offer,"2026-12-23","2026-12-26",rules),{unitPriceCents:9000,basePriceCents:9000,additionalDayUnitPriceCents:4500,extraDays:0});
 assert.equal(seasonalPackagePrice(seating,offer,"2026-12-23","2026-12-27",rules).unitPriceCents,13500);
 assert.throws(()=>seasonalPackagePrice(seating,offer,"2026-12-22","2026-12-26",rules));
 assert.throws(()=>seasonalPackagePrice(seating,offer,"2026-12-23","2026-12-25",rules));
 assert.throws(()=>seasonalPackagePrice(seating,offer,"2026-12-23","2026-12-27",{...rules,allowMultiDay:false}));
});

test("offer lookup is tenant scoped and closes on the configured date",async()=>{
 const calls:unknown[][]=[];
 const row={id:"offer",code:"christmas",business_id:tenant,delivery_date:"2026-12-23",pickup_date:"2026-12-26",pricing_date:"2026-12-25",booking_closes_on:"2026-12-22",included_days:4,active:true};
 const query={select(){return this;},eq(...args:unknown[]){calls.push(args);return this;},async maybeSingle(){return {data:row,error:null};}};
 const db={from(){return query;}} as unknown as SupabaseClient;
 assert.equal((await loadSeasonalFurnitureOffer(db,tenant,"christmas","America/Phoenix",new Date("2026-12-14T12:00:00Z")))?.id,"offer");
 assert.deepEqual(calls.slice(0,3),[["business_id",tenant],["code","christmas"],["active",true]]);
 assert.equal(await loadSeasonalFurnitureOffer(db,"foreign","christmas","America/Phoenix",new Date("2026-12-14T12:00:00Z")),null);
 assert.equal(await loadSeasonalFurnitureOffer(db,tenant,"christmas","America/Phoenix",new Date("2026-12-23T12:00:00Z")),null);
});

test("landing, checkout, and reservation retain the offer and full inventory window",()=>{
 const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");
 const landing=read("components/ChristmasLanding.tsx"),quote=read("lib/mixedCheckoutQuote.ts"),route=read("app/api/public-booking/[businessSlug]/mixed-cart/checkout/route.ts"),sql=read("supabase/migrations/20261215000100_seasonal_furniture_offers.sql");
 assert.ok(landing.indexOf("{furnitureCards.map")<landing.indexOf("{pricedFeatured.map"));
 assert.match(landing,/package=\$\{encodeURIComponent\(pkg.id\)\}/);
 assert.match(quote,/seasonalPackagePrice/);
 assert.match(route,/seasonalOffer:\(quote.seasonalOffer/);
 assert.match(sql,/allocate_timed_rental_booking/);
 assert.match(sql,/jsonb_array_elements\(demand\)/);
 assert.match(sql,/seasonal_furniture_package_price/);
});

test("checkout identity binds the tenant, seasonal offer, occupied dates, and package price",()=>{
 const secret="a".repeat(40),context={businessId:tenant,verifiedCheckoutSessionId:"session",expiresAt:Date.now()+60000};
 const accepted={window:{rentalDate:offer.deliveryDate,rentalEndDate:offer.pickupDate,seasonalOffer:offer.code},quote:{businessId:tenant,currency:"USD",schedule:{eventDate:offer.deliveryDate,pickupDate:offer.pickupDate},seasonalOffer:{id:offer.id,code:offer.code,pricingDate:offer.pricingDate},lines:[{kind:"package",id:"package",quantity:1,unitPriceCents:9000}],snapshot:{settings:{displayMode:"exclusive"},lines:[]}},account:null};
 const token=issueMixedCheckoutIdentity(secret,context,accepted);
 for(const changed of [
  {...accepted,window:{...accepted.window,rentalEndDate:"2026-12-25"}},
  {...accepted,quote:{...accepted.quote,seasonalOffer:{...accepted.quote.seasonalOffer,id:"other"}}},
  {...accepted,quote:{...accepted.quote,lines:[{...accepted.quote.lines[0],unitPriceCents:1}]}},
 ])assert.notEqual(issueMixedCheckoutIdentity(secret,context,changed),token);
 assert.notEqual(issueMixedCheckoutIdentity(secret,{...context,businessId:"foreign"},accepted),token);
});
