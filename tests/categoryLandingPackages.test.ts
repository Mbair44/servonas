import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {categoryLandingPackages} from "../lib/categoryLandingPackages.ts";
import {publicFixedPackage} from "../lib/publicRentalPackages.ts";

const tenant="tenant";
const inventory=[
 {id:"table",name:"Table",category:"Tables",category_id:"tables",daily_price_cents:1000,stock_quantity:20,allow_quantity:true},
 {id:"chair",name:"Chair",category:"Chairs",category_id:"chairs",daily_price_cents:200,stock_quantity:200,allow_quantity:true},
 {id:"bounce",name:"Bounce",category:"Inflatables",category_id:"inflatable",daily_price_cents:5000,stock_quantity:2,allow_quantity:true},
];
function resolved(id:string,components:{inventory_item_id:string;quantity:number}[],status="published",businessId=tenant){
 return publicFixedPackage({id,name:id,description:`${id} description`,image_url:`/${id}.jpg`,business_id:businessId,status,customer_visible:true,weekday_price_cents:5000,weekend_price_cents:6000,rental_bundle_addons:[],rental_bundle_groups:[{id:"group",business_id:tenant,selection_mode:"fixed",min_selections:components.length,max_selections:components.length,rental_bundle_group_items:components.map(item=>({...item,business_id:tenant,upgrade_price_cents:0}))}]},tenant,inventory);
}
const mixed=resolved("mixed",[{inventory_item_id:"table",quantity:2},{inventory_item_id:"chair",quantity:120}]);
test("mixed furniture packages appear on both associated category pages with intact card data",()=>{
 assert.ok(mixed);
 assert.equal(mixed.card.category,null);
 for(const category_id of ["tables","chairs"]){
  const cards=categoryLandingPackages({category_id,status:"published",slug:"tables-chairs",title:"Tables & Chairs"},[mixed],inventory);
  assert.equal(cards.length,1);
  assert.deepEqual(cards[0].components,[{name:"Table",quantity:2},{name:"Chair",quantity:120}]);
  assert.equal(cards[0].weekdayCents,5000);
  assert.equal(cards[0].weekendCents,6000);
  assert.equal(cards[0].imageUrl,"/mixed.jpg");
 }
});
test("newly published furniture appears while unrelated, invalid, and foreign packages stay out",()=>{
 const table=resolved("new",[{inventory_item_id:"table",quantity:1}]);
 const unrelated=resolved("inflatable",[{inventory_item_id:"bounce",quantity:1}]);
 const mixedUnrelated=resolved("hybrid",[{inventory_item_id:"table",quantity:1},{inventory_item_id:"bounce",quantity:1}]);
 assert.equal(resolved("draft",[{inventory_item_id:"table",quantity:1}],"draft"),null);
 assert.equal(resolved("archived",[{inventory_item_id:"table",quantity:1}],"archived"),null);
 assert.equal(resolved("foreign",[{inventory_item_id:"table",quantity:1}],"published","other"),null);
 assert.equal(resolved("inactive",[{inventory_item_id:"missing",quantity:1}]),null);
 assert.equal(resolved("invalid",[{inventory_item_id:"table",quantity:21}]),null);
 const cards=categoryLandingPackages({category_id:"tables",status:"published",slug:"tables",title:"Tables"},[mixed!,table!,unrelated!,mixedUnrelated!],inventory);
 assert.deepEqual(cards.map(card=>card.id),["mixed","new"]);
});
test("both routes preserve SEO and tracking while rendering package cards before products",()=>{
 const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");
 for(const path of ["app/sites/[siteSlug]/[promotionSlug]/page.tsx","app/sites/domain/[domain]/[promotionSlug]/page.tsx"]){
  const route=read(path);
  assert.match(route,/categoryLandingPackages\(categoryPage,await loadPublicRentalPackages\(db,/);
  assert.match(route,/packages=\{packages\}/);
  assert.match(route,/TenantLandingSchema/);
  assert.match(route,/TenantBookingFunnelTracker/);
  assert.match(route,/tenantMetadata/);
 }
 const landing=read("components/CategoryLanding.tsx");
 assert.ok(landing.indexOf("packages.map(pkg=>")<landing.indexOf("items.map(item=>"));
 assert.match(landing,/bookingHref=\{`\$\{bookingUrl\}\?package=\$\{pkg.id\}`\}/);
 assert.match(landing,/BusinessRentalProductCard/);
});
