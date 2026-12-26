import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("manage-booking payment creation uses effective committed balance",()=>{
 const source=readFileSync(new URL("../app/api/manage-booking/[token]/pay/route.ts",import.meta.url),"utf8");
 assert.match(source,/recoveryBalance\(b\)/);
 assert.match(source,/claim_jira183_booking_checkout/);
 assert.match(source,/effective_balance_cents/);
 assert.doesNotMatch(source,/const amount=requestDeposit\?[^;]+:Number\(b\.balance_due_cents\)/);
});
