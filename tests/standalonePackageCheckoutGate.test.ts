import test from "node:test";
import assert from "node:assert/strict";
import { standalonePackageCheckoutEnabled, mixedPackageCheckoutEnabled } from "../lib/mixedCheckoutGate.ts";

test("standalone package checkout is disabled by default and tenant scoped",()=>{
  const oldEnabled=process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED;
  const oldIds=process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS;
  delete process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED;
  delete process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS;
  assert.equal(standalonePackageCheckoutEnabled("copper"),false);
  process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED="true";
  process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS="copper-state";
  assert.equal(standalonePackageCheckoutEnabled("copper-state"),true);
  assert.equal(standalonePackageCheckoutEnabled("other"),false);
  assert.equal(mixedPackageCheckoutEnabled("copper-state"),false);
  if(oldEnabled===undefined)delete process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED;else process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED=oldEnabled;
  if(oldIds===undefined)delete process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS;else process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS=oldIds;
});

test("standalone release does not authorize mixed package plus rental carts",async()=>{
  const {readFile}=await import("node:fs/promises");
  const route=await readFile(new URL("../app/api/public-booking/[businessSlug]/mixed-cart/checkout/route.ts",import.meta.url),"utf8");
  assert.match(route,/selections\.length>0&&selections\.every\(line=>line\.kind==="package"\)/);
});

test("standalone gate accepts JSON-array and quoted production allow-list values",()=>{
  const oldEnabled=process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED;
  const oldIds=process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS;
  process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED="true";
  process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS='["copper-state", "other"]';
  assert.equal(standalonePackageCheckoutEnabled("copper-state"),true);
  process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS='"copper-state"';
  assert.equal(standalonePackageCheckoutEnabled("copper-state"),true);
  if(oldEnabled===undefined)delete process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED;else process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED=oldEnabled;
  if(oldIds===undefined)delete process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS;else process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS=oldIds;
});

test("package storefront uses standalone eligibility when mixed checkout is disabled",async()=>{
  const {readFile}=await import("node:fs/promises");
  const client=await readFile(new URL("../components/PartyRentalBookingClient.tsx",import.meta.url),"utf8");
  assert.match(client,/mixedCheckoutEnabled\|\|setupService\.standalonePackageCheckoutEnabled/);
  assert.match(client,/Boolean\(v\.mixedCheckoutEnabled\|\|v\.standalonePackageCheckoutEnabled\)/);
});
