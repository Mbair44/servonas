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
