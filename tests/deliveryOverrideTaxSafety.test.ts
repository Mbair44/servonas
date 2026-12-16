import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("delivery override fails closed until a tax-aware amendment can preserve accepted totals",()=>{
  const source=readFileSync(new URL("../app/app/[businessSlug]/jobs/actions.ts",import.meta.url),"utf8");
  const start=source.indexOf("export async function overrideBookingDeliveryFee");
  const end=source.indexOf("export async function chargeCompletedJobCardOnFile",start);
  const action=source.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(action,/Delivery changes need a tax-aware booking amendment review/);
  assert.doesNotMatch(action,/\.from\(["'](?:bookings|invoices|invoice_fees|jobs)["']\)\.update/);
});
