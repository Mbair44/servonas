import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("amendment commit route is development-gated and calls the derived RPC",()=>{
 const source=readFileSync(new URL("../app/api/workspace/[businessSlug]/amendments/commit/route.ts",import.meta.url),"utf8");
 assert.match(source,/TICKET39_AMENDMENT_COMMIT_ENABLED/);assert.match(source,/NEXT_PUBLIC_APP_ENV===\"production\"/);assert.match(source,/commit_booking_amendment_setup_derived/);assert.doesNotMatch(source,/p_new_total_cents/);
});
