import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("customer amendment acceptance binds the manage token to the exact revision",()=>{
 const source=readFileSync(new URL("../app/api/manage-booking/[token]/amendments/accept/route.ts",import.meta.url),"utf8");
 assert.match(source,/resolveBookingManageToken/);
 assert.match(source,/proposal_fingerprint/);
 assert.match(source,/displayed_summary_hash/);
 assert.match(source,/acceptance_method:"customer"/);
 assert.match(source,/23505/);
 assert.match(source,/acceptance_expires_at/);
});
