import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

test("themed banner checkout route uses server prices and booking item reservations",async()=>{
 const route=await readFile(new URL("../app/api/checkout/route.ts",import.meta.url),"utf8");
 const eligibility=await readFile(new URL("../lib/themedBannerEligibility.ts",import.meta.url),"utf8");
 assert.ok(eligibility.includes("job_addon_catalog!inner(id,name,public_description,image_url,default_unit_price_cents,is_taxable,tax_code,is_active,customer_visible,visibility)"));
 for(const expected of ["amountCents:Number(selection.banner!.default_unit_price_cents)","themed_banner:${selection.bannerId}:${selection.inventoryItemId}","add_public_themed_banners_to_booking","bookingItemId:bookingItemByInventoryId.get(selection.inventoryItemId!)"])assert.ok(route.includes(expected),expected);
 assert.ok(!route.includes("themedBannerPriceCents"));
});
