import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const home=readFileSync("apps/mobile/app/(technician)/technician/[businessId].tsx","utf8");
const api=readFileSync("apps/mobile/lib/api.ts","utf8");

test("technician home renders a read-only time clock card from the shared endpoint",()=>{
  assert.match(api,/mobileTimekeepingResponseSchema/);
  assert.match(api,/\/timekeeping/);
  assert.match(home,/mobileTimekeeping\(businessId,signal\)/);
  assert.match(home,/TimeClockCard/);
  assert.match(home,/todayPayableSeconds/);
  assert.match(home,/workweek\.regularSeconds/);
  assert.match(home,/Clocked In/);
  assert.match(home,/Clocked Out/);
  assert.match(home,/On Break/);
  assert.doesNotMatch(home,/clock-in\//);
  assert.doesNotMatch(home,/start-break\//);
});

test("time clock hides when disabled or ineligible and refreshes on foreground",()=>{
  assert.match(home,/!data\.enabled\|\|!data\.eligible/);
  assert.match(home,/AppState\.addEventListener\("change"/);
  assert.match(home,/state===\"active\"/);
  assert.match(home,/timekeeping\.refetch\(\)/);
});
