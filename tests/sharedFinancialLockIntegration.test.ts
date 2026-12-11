import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("payment and recurring collection paths call the shared financial lock",()=>{
 const pay=readFileSync(new URL("../app/api/manage-booking/[token]/pay/route.ts",import.meta.url),"utf8");
 const checkout=readFileSync(new URL("../app/api/invoice/[token]/checkout/route.ts",import.meta.url),"utf8");
 const recurring=readFileSync(new URL("../lib/financial/recurringBilling.ts",import.meta.url),"utf8");
 for(const source of [pay,checkout,recurring])assert.match(source,/lock_booking_financial_operations/);
});
