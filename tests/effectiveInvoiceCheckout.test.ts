import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("public invoice checkout uses the effective linked booking balance",()=>{
 const source=readFileSync(new URL("../app/api/invoice/[token]/checkout/route.ts",import.meta.url),"utf8");
 assert.match(source,/effectiveBookingObligation/);
 assert.match(source,/effectiveBalanceCents/);
 assert.match(source,/balanceDueCents:effectiveBalanceCents/);
 assert.match(source,/idempotency_key/);
});
