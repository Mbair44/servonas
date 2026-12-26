import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("owner refund review displays the latest committed setup overpayment without dispatch",()=>{
 const page=readFileSync(new URL("../app/app/[businessSlug]/financials/refunds/[bookingId]/page.tsx",import.meta.url),"utf8");
 assert.match(page,/requireFinancialAdministrationCapability\(businessSlug,"invoices"\)/);
 assert.match(page,/canReviewRefunds\(role,isPlatformAdmin\)/);
 assert.match(page,/from\("booking_amendment_invoice_adjustments"\).*?eq\("business_id",business.id\).*?eq\("booking_id",bookingId\).*?limit\(1\)/);
 assert.match(page,/collected_overpayment_cents/);
 assert.match(page,/No refund is issued automatically/);
 assert.doesNotMatch(page,/stripe\.refunds\.create|payment_refunds"\)\.insert/);
});
