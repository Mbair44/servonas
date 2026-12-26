import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("Android push registration, permission prompts, alerts, and push navigation are disabled",()=>{
  const device=readFileSync("apps/mobile/lib/deviceNotifications.ts","utf8");
  const layout=readFileSync("apps/mobile/app/_layout.tsx","utf8");
  const home=readFileSync("apps/mobile/app/index.tsx","utf8");
  const manifest=JSON.parse(readFileSync("apps/mobile/app.json","utf8"));
  const config=readFileSync("apps/mobile/app.config.js","utf8");
  assert.match(device,/Platform\.OS==="android"\)return \{kind:"unsupported"/);
  assert.match(device,/if\(Platform\.OS!=="ios"\)return \{remove:/);
  assert.match(layout,/if\(Platform\.OS==="android"\)\{setReady\(true\);return;\}/);
  assert.match(layout,/shouldShowBanner:Platform\.OS!=="android"/);
  assert.match(home,/Platform\.OS!=="android" && <Button title="Enable incoming text notifications"/);
  for(const permission of ["POST_NOTIFICATIONS","RECORD_AUDIO","SYSTEM_ALERT_WINDOW"])
    assert.ok(manifest.expo.android.blockedPermissions.includes(`android.permission.${permission}`));
  assert.match(device,/if\(Platform\.OS!=="ios"\)return \{kind:"unsupported"/);
  assert.doesNotMatch(config,/Configure the production GOOGLE_SERVICES_JSON/);
});
