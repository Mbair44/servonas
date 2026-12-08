import test from "node:test";
import assert from "node:assert/strict";
import {standalonePackageCheckoutEnabled,mixedPackageCheckoutEnabled} from "../lib/mixedCheckoutGate.ts";

test("standalone package gate is tenant-scoped and never enables mixed checkout",()=>{
 const old=process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED,ids=process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS;
 process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED="true";
 process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS="tenant-a";
 assert.equal(standalonePackageCheckoutEnabled("tenant-a"),true);
 assert.equal(standalonePackageCheckoutEnabled("tenant-b"),false);
 assert.equal(mixedPackageCheckoutEnabled("tenant-a"),false);
 if(old===undefined)delete process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED;else process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED=old;
 if(ids===undefined)delete process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS;else process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS=ids;
});

test("tenant public configuration exposes standalone eligibility separately from mixed checkout",async()=>{
 const {readFile}=await import("node:fs/promises");
 const setup=await readFile(new URL("../app/api/public-booking/[businessSlug]/setup-service/route.ts",import.meta.url),"utf8");
 assert.match(setup,/standalonePackageCheckoutEnabled: standalonePackageCheckoutEnabledForTenant/);
 assert.match(setup,/mixedCheckoutEnabled, standalonePackageCheckoutEnabled/);
});

test("standalone eligibility is package-only",async()=>{
 const {readFile}=await import("node:fs/promises");
 const source=await readFile(new URL("../app/api/public-booking/[businessSlug]/mixed-cart/checkout/route.ts",import.meta.url),"utf8");
 assert.match(source,/selections\.length>0&&selections\.every\(line=>line\.kind==="package"\)/);
});
