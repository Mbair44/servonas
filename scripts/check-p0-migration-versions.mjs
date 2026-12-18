import {readdir} from "node:fs/promises";
import assert from "node:assert/strict";
const files=(await readdir("supabase/migrations")).filter(x=>x.endsWith(".sql"));
for (const [version, expected] of [
  ["20261217040000","20261217040000_p0_rpc_security_hotfix.sql"],
  ...(files.some(x=>x.includes("_p0_completion_payment_claim.sql")) ? [
    ["20261217060000","20261217060000_p0_completion_payment_claim.sql"],
    ["20261217060001","20261217060001_p0_verified_payment_retry.sql"],
    ["20261217060002","20261217060002_p0_checkout_collection_coordination.sql"],
    ["20261217060003","20261217060003_p0_completion_billing_receipts.sql"],
  ] : []),
  ...(files.some(x=>x.includes("_p0_rental_return_custody.sql"))
    ? [["20261217050000","20261217050000_p0_rental_return_custody.sql"]] : []),
]) {
  const matches=files.filter(x=>x.startsWith(version+"_"));
  assert.deepEqual(matches,[expected],`Version ${version} must have one owner`);
  console.log("PASS",expected);
}
