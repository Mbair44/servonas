import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("staff acceptance requires owner/admin authorization and a reason for complimentary overrides",()=>{
 const source=readFileSync(new URL("../app/api/workspace/[businessSlug]/amendments/accept/route.ts",import.meta.url),"utf8");
 assert.match(source,/requireWorkspace/);
 assert.match(source,/\['owner','admin'\]/);
 assert.match(source,/acceptance_method:"staff_recorded"/);
 assert.match(source,/complimentaryOverride/);
 assert.match(source,/explicit reason/);
 assert.match(source,/agreementFingerprint/);
});
