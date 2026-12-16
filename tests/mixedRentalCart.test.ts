import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as cart from "../lib/mixedRentalCart.ts";
import {packagePreviewSchedule} from "../lib/packageAvailability.ts";
import {publicPackageSavings} from "../lib/publicRentalPackages.ts";
import {rentalBundleUsesWeekendPrice} from "../lib/rentalBundleResolver.ts";

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const house=id(1),table=id(2),chair=id(3),large=id(4),small=id(5),addon=id(6);
const equipment=new Map([
 [large,[{inventoryItemId:table,quantity:4},{inventoryItemId:chair,quantity:24}]],
 [small,[{inventoryItemId:table,quantity:2},{inventoryItemId:chair,quantity:12}]],
]);
const example=cart.cartSelections({[house]:1,[table]:3,[chair]:10},{[large]:1,[small]:1},{[addon]:1});
const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("mixed selections aggregate package multiples and direct equipment before availability",()=>{
 assert.deepEqual(Object.fromEntries(cart.mixedCartEquipment(example,equipment).map(item=>[item.inventoryItemId,item.quantity])),{[house]:1,[table]:9,[chair]:46});
 assert.deepEqual(cart.mixedCartEquipment(cart.cartSelections({}, {[small]:2},{}),equipment),[{inventoryItemId:table,quantity:4},{inventoryItemId:chair,quantity:24}]);
 assert.deepEqual(cart.mixedResourceShortfalls([{name:"Shared tables",required:9,available:8},{name:"Chairs",required:46,available:60}]),["Shared tables: cart needs 9, 8 available."]);
 assert.throws(()=>cart.mixedCartEquipment(example,new Map()),/no longer available/);
});
test("contract rejects duplicate selections, tampered price or components, and invalid quantities",()=>{
 const line={kind:"package",id:large,quantity:1};
 for(const selections of [[line,line],[{...line,unitPriceCents:1}],[{...line,components:[]}],[{...line,quantity:0}],[{...line,quantity:1.5}],[{...line,id:"foreign-slug"}]])
  assert.throws(()=>cart.parseRentalSelections(selections));
 assert.deepEqual(cart.parseRentalSelections([line]),[line]);
 assert.deepEqual(cart.cartSelections({}, {[large]:0,[small]:2},{}),[{kind:"package",id:small,quantity:2}]);
});

function handler({visible=true,available=10,businessId="tenant"}={}){
 const seen:{business?:string;items?:{inventoryItemId:string;quantity:number}[];dates?:string[];packageBusiness?:string}={};
 const code=ts.transpileModule(read("app/api/public-booking/[businessSlug]/mixed-cart/route.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports:{POST?: (...args: any[]) => any}={};
 const modules:Record<string,unknown>={
  "@/lib/electricalConfiguration":{loadElectricalSnapshot:async()=>({state:"nonpowered",items:[]}),publicElectricalSnapshot:(value:unknown)=>value},
  "@/lib/seasonalFurnitureOffer":{loadSeasonalFurnitureOffer:async()=>null,eligibleSeasonalFurniturePackages:()=>[],seasonalPackagePrice:()=>0},
  "next/server":{NextResponse:{json:(data:object,options:{status:number})=>Response.json(data,options)}},
  "@/app/book/[businessSlug]/loadPublicBookingData":{loadPublicBookingSettings:async()=>({business_id:businessId})},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>({})},
  "@/lib/publicRentalPackages":{publicPackageSavings,loadPublicRentalPackages:async(_db:unknown,tenant:string,ids:string[])=>{
   seen.packageBusiness=tenant;
   return visible&&tenant==="tenant"?ids.flatMap(id=>equipment.has(id)?[{card:{id,name:"Seating"},items:equipment.get(id),allowPromotions:true,
    priceForDate:(date:string)=>(id===large?9000:4500)+(rentalBundleUsesWeekendPrice(date)?500:0)}]:[]):[];
  }},
  "@/lib/packageAvailability":{packagePreviewSchedule},
  "@/lib/mobileRentalPreview":{previewMobileRentalAvailability:async(_db:unknown,business:string,{items}:{items:typeof seen.items},preview:boolean)=>{
   seen.business=business;seen.items=items;
   assert.ok(preview);
   return {conflicts:[],packageResources:[{name:"Tables",required:items?.find(item=>item.inventoryItemId===table)?.quantity??0,available}]};
  }},
  "@/lib/mixedRentalCart":cart,
  "@/lib/rentalDatePricing":{resolveRentalItemPrice:async(_db:unknown,input:{rentalItemId:string;rentalDate:string;rentalEndDate:string})=>{
   seen.dates=[input.rentalDate,input.rentalEndDate];
   const price=input.rentalItemId===house?19500:input.rentalItemId===table?1000:250;
   return {item:{name:input.rentalItemId},finalRentalPriceCents:price*(input.rentalDate===input.rentalEndDate?1:2)};
  }},
  "@/lib/customerAddonEligibility":{eligibleCustomerAddons:async()=>[{id:addon,name:"Accessory",max_customer_quantity:1,default_unit_price_cents:1000}]},
  "@/lib/discounts":{validateRentalPromo:async()=>({ok:true,discountCents:500})},
  "@/lib/thanksgivingRentalOffer":{},
  "@/lib/rentalPricing":{},
 };
 runInNewContext(code,{exports,require:(name:string)=>{assert.ok(name in modules,name);return modules[name];},console});
 const request=(selections:unknown,start="2031-07-10T09:00",end="2031-07-10T17:00",promoCode?:string)=>exports.POST!(new Request("https://example.test",{method:"POST",body:JSON.stringify({selections,start,end,promoCode})}),{params:Promise.resolve({businessSlug:"tenant"})}) as Promise<Response>;
 return {request,seen};
}

test("read-only server preview prices package lines once and reprices dated rentals and savings",async()=>{
 const {request,seen}=handler();
 const selection=cart.cartSelections({[house]:1,[table]:2},{[large]:1},{[addon]:1});
 const weekday=await (await request(selection)).json();
 assert.equal(weekday.available,true);
 assert.equal(weekday.rentalSubtotalCents,30500);
 assert.equal(weekday.addonSubtotalCents,1000);
 assert.equal(weekday.lines.find((line:cart.CartPreviewLine)=>line.kind==="package").savingsCents,1000);
 assert.equal(seen.business,"tenant");
 assert.equal(seen.items?.find(item=>item.inventoryItemId===table)?.quantity,6);
 const weekend=await (await request(selection,"2031-07-11T09:00","2031-07-11T17:00","SAVE")).json();
 assert.equal(weekend.rentalSubtotalCents,31000);
 assert.equal(weekend.totalCents,31500);
 assert.deepEqual(seen.dates,["2031-07-11","2031-07-11"]);
 assert.equal((await request(selection,"2031-07-11T09:00","2031-07-12T17:00")).status,400);
});

test("mixed preview rejects hidden and foreign packages, tampering, and reports combined shortages",async()=>{
 assert.equal((await handler({visible:false}).request(example)).status,409);
 assert.equal((await handler({businessId:"other"}).request(example)).status,409);
 assert.equal((await handler().request([{kind:"package",id:large,quantity:1,unitPriceCents:1}])).status,400);
 const shortage=await (await handler({available:8}).request(example)).json();
 assert.equal(shortage.available,false);
 assert.match(shortage.issues[0],/cart needs 9, 8 available/);
});

test("booking client gates checkout and the mixed hook revalidates and rejects stale increases",()=>{
 const client=read("components/PartyRentalBookingClient.tsx");
 const hook=read("components/useMixedRentalCart.ts");
 const route=read("app/api/public-booking/[businessSlug]/mixed-cart/route.ts");
 assert.match(client,/shouldRenderCheckoutScreen=mixed.hydrated&&!packageCartActive/);
 assert.match(client,/checkoutInFlight.current\|\|!mixed.hydrated\|\|packageCartActive/);
 assert.match(hook,/cartSelections\(cart.rentals,cart.packages,cart.addons\)/);
 assert.match(hook,/latest.current!==current/);
 assert.match(hook,/quote\?.key===key/);
 assert.match(hook,/if\(!value.available\)/);
 assert.doesNotMatch(client,/mixed\.quote\?\.depositCents/);
 assert.match(read("app/api/public-booking/[businessSlug]/mixed-cart/checkout/route.ts"),/quoteMixedCheckout/);
 assert.doesNotMatch(route,/\.insert\(|\.update\(|checkout.sessions|paymentIntents/);
});
