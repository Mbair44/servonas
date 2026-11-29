import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const action=readFileSync("app/app/[businessSlug]/timecards/actions.ts","utf8");
const page=readFileSync("app/app/[businessSlug]/timecards/page.tsx","utf8");
const initializer=readFileSync("components/TimecardsPeriodInitializer.tsx","utf8");

test("timecards initialization is owner/admin guarded and invokes the existing generator only in a server action",()=>{
 assert.match(action,/"use server"/);
 assert.match(action,/requireWorkspace/);
 assert.match(action,/canManageBusiness/);
 assert.match(action,/generatePayPeriods/);
 assert.match(action,/periodCount:4/);
 assert.match(action,/settings\?\.enabled/);
 assert.match(action,/future_schedule/);
 assert.doesNotMatch(page,/\.rpc\(/);
});

test("dashboard renders explicit initialization rather than mutating on GET and keeps zero-hour active employees",()=>{
 assert.match(page,/TimecardsPeriodInitializer/);
 assert.match(page,/needsGeneration/);
 assert.match(page,/scheduled_payday/);
 assert.match(page,/employee\.is_active\|\|employee\.hasRecordedTime/);
 assert.match(initializer,/useEffect/);
 assert.match(initializer,/action\(\)/);
 assert.match(initializer,/Retry Generation/);
});
