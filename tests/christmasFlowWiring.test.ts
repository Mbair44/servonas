import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=(path:string)=>readFile(new URL(`../${path}`,import.meta.url),"utf8");

test("Christmas storefront locks dates while standard calendar selects a replacement date",async()=>{
 const client=await read("components/PartyRentalBookingClient.tsx");
 assert.match(client,/holidayOffer==="christmas"\?<section className="rental-storefront-header"/);
 assert.match(client,/function chooseCalendarDay\(value:string\)\{if\(holidayOffer==="christmas"\)return;/);
 assert.match(client,/applyDate\(value,source,Boolean\(date&&date!==value\)\)/);
 assert.doesNotMatch(client,/Last day of rental/);
 assert.match(client,/Need a multi-day rental\?/);
 assert.match(client,/CHRISTMAS_MESSAGE/);
});

test("both booking domains and custom checkout carry the fixed offer",async()=>{
 const files=await Promise.all(["app/book/[businessSlug]/page.tsx","app/sites/domain/[domain]/booking/page.tsx","app/sites/domain/[domain]/booking/checkout/page.tsx"].map(read));
 for(const source of files){assert.match(source,/christmasBookingOpen\(settings\.business_id\)/);assert.match(source,/christmasRentalWindow\(\)\.pickup/);}
 const checkout=await read("app/api/checkout/route.ts");
 assert.match(checkout,/assertPublicRentalPeriod/);
 assert.match(checkout,/pickup_date:body\.rentalEndDate/);
 assert.match(checkout,/rental_offer:"christmas"/);
 const mixedCart=await read("components/useMixedRentalCart.ts");
 assert.match(mixedCart,/offer==="christmas"\?"\.christmas":""/);
});

test("allocator retains the occupied dates and shifts only the campaign pricing lookups",async()=>{
 const prior=await read("supabase/migrations/20261204001000_christmas_rental_extensions.sql");
 const next=await read("supabase/migrations/20261214190000_christmas_fixed_day_pricing.sql");
 assert.match(prior,/booking_inventory_reservations|allocator's real dates/);
 assert.match(next,/delivery=date '2026-12-23' and pickup=date '2026-12-26'/);
 assert.match(next,/definition:=replace\(definition,'date ''2026-12-25''','p_rental_date'\)/);
 assert.match(next,/v_days>v_max_days/);
 assert.doesNotMatch(next,/update public\.booking_inventory_reservations/);
});
