import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("web rescheduling exposes three explicit pricing modes and defaults safely",async()=>{
 const form=await readFile(new URL("../components/JobForm.tsx",import.meta.url),"utf8");
 assert.match(form,/pricingMode:"keep_original"/);
 assert.match(form,/Keep Original Pricing/);
 assert.match(form,/Apply New-Date Pricing/);
 assert.match(form,/Custom Pricing/);
 assert.match(form,/This estimate does not recalculate tax or authorize a financial change/);
 assert.match(form,/Preview only/);
 assert.match(form,/pricingChangeBlocked/);
});

test("date-only linked booking saves preserve all generic-editor financial inputs",async()=>{
 const action=await readFile(new URL("../app/app/[businessSlug]/jobs/actions.ts",import.meta.url),"utf8");
 assert.match(action,/pricingMode = text\(formData, "pricingMode"\) \|\| "keep_original"/);
 assert.match(action,/payload\.subtotal = owned\.subtotal/);
 assert.match(action,/payload\.tax_amount = owned\.tax_amount/);
 assert.match(action,/payload\.discount_amount = owned\.discount_amount/);
 assert.match(action,/payload\.discount_snapshot = owned\.discount_snapshot/);
 assert.match(action,/revised financial application is not available yet/);
});

test("custom pricing requires privileged authorization and a reason before any application",async()=>{
 const action=await readFile(new URL("../app/app/[businessSlug]/jobs/actions.ts",import.meta.url),"utf8");
 assert.match(action,/role === "owner" \|\| role === "admin"/);
 assert.match(action,/customPricingReason\.length < 3/);
 assert.match(action,/preview-only/);
});
