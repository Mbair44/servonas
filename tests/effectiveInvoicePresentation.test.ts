import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("public invoice presentation reads the effective linked booking obligation",()=>{
 const source=readFileSync(new URL("../app/invoice/[token]/page.tsx",import.meta.url),"utf8");
 assert.match(source,/effectiveBookingObligation/);
 assert.match(source,/effectiveBalanceCents/);
 assert.match(source,/Amount due/);
 assert.match(source,/tax_snapshot/);
});
