import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("linked rental edit UI locks billing controls while preserving authoritative values",async()=>{
 const [form,page]=await Promise.all([
  readFile(new URL("../components/JobForm.tsx",import.meta.url),"utf8"),
  readFile(new URL("../app/app/[businessSlug]/jobs/[jobId]/edit/page.tsx",import.meta.url),"utf8"),
 ]);
 assert.match(page,/linkedRentalBooking=\{Boolean\(rentalBooking\)\}/);
 assert.match(form,/readOnly=\{billingLocked\}/);
 assert.match(form,/disabled=\{billingLocked\}/);
 assert.match(form,/Pricing is locked to the original booking/);
 assert.match(form,/Financial changes are not available through this editor/);
 assert.match(form,/billingLocked\?\<div className="job-billing-locked-field"/);
});

test("pricing review uses full-width readable responsive layout and preserves preview-only safety",async()=>{
 const form=await readFile(new URL("../components/JobForm.tsx",import.meta.url),"utf8");
 assert.match(form,/job-pricing-mode/);
 assert.match(form,/grid-template-columns:auto minmax\(0,1fr\)/);
 assert.match(form,/overflow-wrap:anywhere/);
 assert.match(form,/This estimate does not recalculate tax or authorize a financial change/);
 assert.match(form,/pricingChangeBlocked/);
});
