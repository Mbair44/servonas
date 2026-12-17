import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { calculateDeliveryPrice } from "../lib/deliveryPricing.ts";

test("read-only delivery quotes share existing mileage pricing without persistence",async()=>{
 const source=await readFile(new URL("../lib/deliveryQuote.ts",import.meta.url),"utf8");
 assert.match(source,/export async function quoteBusinessDeliveryReadOnly/);
 assert.match(source,/persist:false/);
 assert.match(source,/if\(persist\)await db\.from\("delivery_fee_settings"\)\.update/);
 assert.match(source,/if\(!usableCache&&persist\)\{[\s\S]*?db\.from\("delivery_route_cache"\)\.upsert/);
 assert.match(source,/export async function quoteBusinessDeliveryReadOnly[\s\S]*?persist:false/);
 assert.match(source,/resolveOrigin=options\.resolveOrigin\?\?resolveGoogleAddress/);
 assert.match(source,/route=options\.route\?\?routeDistance/);
 const settings={enabled:true,pricingMethod:"per_mile" as const,freeRadiusMiles:5,tiers:[],perMileRateCents:100,minimumFeeCents:300,maximumDistanceMiles:30,outsideAreaAction:"block" as const,longDistanceFeeCents:0};
 assert.equal(calculateDeliveryPrice(8,settings).feeCents,300);
 assert.equal(calculateDeliveryPrice(31,settings).eligible,false);
});
