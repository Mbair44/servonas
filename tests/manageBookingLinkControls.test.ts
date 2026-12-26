import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("manage booking link controls retain a newly generated URL only in page memory", () => {
  const source = readFileSync(new URL("../components/ManageBookingLinkControls.tsx", import.meta.url), "utf8");
  assert.match(source, /useState<string \| null>\(null\)/);
  assert.match(source, /if \(currentUrl\)/);
  assert.match(source, /setCurrentUrl\(result\.url\)/);
  const actions=readFileSync(new URL("../app/app/[businessSlug]/jobs/[jobId]/manageBookingActions.ts",import.meta.url),"utf8");
  const issuer=readFileSync(new URL("../lib/bookingManage/staffLink.ts",import.meta.url),"utf8");
  assert.match(actions,/requireFinancialWorkspace/);
  assert.match(actions,/action==="regenerate"/);
  assert.match(issuer,/if\(rotate\)/);
  assert.match(issuer,/\.eq\("business_id",businessId\).*\.neq\("token_hash",hash\)/s);
  assert.doesNotMatch(source, /localStorage|sessionStorage/);
});
