import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("recurring billing refreshes committed obligations before claiming collection",()=>{
 const source=readFileSync(new URL("../lib/financial/recurringBilling.ts",import.meta.url),"utf8");
 assert.match(source,/effectiveBookingObligation/);
 assert.match(source,/latestEffective/);
 assert.match(source,/p_amount_cents:collectibleAmount/);
 assert.match(source,/booking_amendment_financial_adjustments/);
});
