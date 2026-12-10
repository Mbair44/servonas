import assert from "node:assert/strict";
import test from "node:test";
import { setupServicePerProductSelectionEnabledForBusiness } from "../lib/setupCheckoutGate.ts";

test("per-product setup integration is disabled by default", () => {
  const previousEnabled = process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED;
  const previousBusinesses = process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS;
  delete process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED;
  delete process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS;
  assert.equal(setupServicePerProductSelectionEnabledForBusiness("tenant-1"), false);
  if (previousEnabled === undefined) delete process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED;
  else process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED = previousEnabled;
  if (previousBusinesses === undefined) delete process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS;
  else process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS = previousBusinesses;
});

test("per-product setup integration requires explicit tenant allow-list", () => {
  const previousEnabled = process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED;
  const previousBusinesses = process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS;
  process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED = "true";
  process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS = "tenant-1,tenant-2";
  assert.equal(setupServicePerProductSelectionEnabledForBusiness("tenant-1"), true);
  assert.equal(setupServicePerProductSelectionEnabledForBusiness("tenant-3"), false);
  if (previousEnabled === undefined) delete process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED;
  else process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED = previousEnabled;
  if (previousBusinesses === undefined) delete process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS;
  else process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS = previousBusinesses;
});
