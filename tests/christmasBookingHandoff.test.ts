import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {publicRentalPriceFailureMessage} from "../lib/publicRentalPriceError";
import * as holiday from "../lib/thanksgivingRentalOffer";

const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

test("a non-extendable catalog item cannot suppress valid Christmas prices",async()=>{
 const route=ts.transpileModule(read("app/api/public-booking/[businessSlug]/rental-prices/route.ts"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS},
 }).outputText;
 const from=(table:string)=>{let id="";const query={select:()=>query,ilike:()=>query,eq:(field:string,value:string)=>{if(field==="id")id=value;return query;},maybeSingle:async()=>({data:table==="booking_settings"?{business_id:holiday.COPPER_STATE_BOUNCE_BUSINESS_ID}:{name:id==="table"?"Table":"White Castle",category:id==="table"?"Furniture":"Inflatable"}})};return query;};
 const modules:Record<string,unknown>={
  "next/server":{NextResponse:Response},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>({from})},
  "@/lib/thanksgivingRentalOffer":holiday,
  "@/lib/publicRentalPriceError":{publicRentalPriceFailureMessage},
  "@/lib/rentalDatePricing":{resolveRentalItemPrice:async(_db:unknown,input:{rentalItemId:string;offer:string;rentalDate:string;rentalEndDate:string})=>{
   assert.equal(input.offer,"christmas");
   assert.equal(input.rentalDate,"2026-12-23");
   assert.equal(input.rentalEndDate,"2026-12-26");
   if(input.rentalItemId==="table")throw Error("This rental is limited to one standard rental period.");
   const cents=input.rentalItemId==="white-castle"?18500:19500;
   return {dateAdjustedBasePriceCents:cents,totalUnitPriceCents:cents,finalRentalPriceCents:cents,rentalDays:4,christmasExtraDays:0};
  }},
 };
 const exports:{POST?: (...args: any[]) => any}={};
 runInNewContext(route,{exports,require:(name:string)=>modules[name]});
 const response:Response=await exports.POST!(new Request("https://example.test",{method:"POST",body:JSON.stringify({
  offer:"christmas",rentalDate:"2026-12-23",rentalEndDate:"2026-12-26",itemIds:["white-castle","table","castle"],
 })}),{params:Promise.resolve({businessSlug:"tenant"})});
 assert.equal(response.status,200);
 const {prices}=await response.json();
 assert.equal(prices[0].totalUnitPriceCents,18500);
 assert.match(prices[1].error,/Price unavailable/);
 assert.equal(prices[2].totalUnitPriceCents,19500);
});

test("checkout keeps the campaign marker and dated prices never use the catalog fallback",()=>{
 const client=read("components/PartyRentalBookingClient.tsx");
 assert.match(client,/nextUrl\.searchParams\.set\("offer",holidayOffer\)/);
 for(const path of ["app/book/[businessSlug]/booking/page.tsx","app/sites/domain/[domain]/booking/checkout/page.tsx"]){
  assert.match(read(path),/holidayOffer=\{query\.offer==="christmas"/);
 }
 assert.match(client,/if\(date&&endDate\)return \{rentalDays:1,baseUnitPriceCents:NaN/);
});
