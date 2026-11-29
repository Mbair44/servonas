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

test("time clock uses one pending, idempotent mutation and persisted state refresh",()=>{
  assert.match(home,/useMutation\(\{retry:false/);
  assert.match(home,/Crypto\.randomUUID\(\)/);
  assert.match(home,/requestIds\.current\[operation\]\?\?Crypto\.randomUUID/);
  assert.match(home,/if\(punch\.isPending\)return/);
  assert.match(home,/await refreshRef\.current\(\)/);
  assert.match(home,/contextRef\.current!==variables\.context/);
  assert.match(home,/mobileClockIn/);
  assert.match(home,/mobileClockOut/);
  assert.match(home,/mobileStartBreak/);
  assert.match(home,/mobileEndBreak/);
});

test("time clock exposes the correct controls for shift and break state",()=>{
  assert.match(home,/status===\"Clocked Out\"/);
  assert.match(home,/status===\"On Break\"/);
  assert.match(home,/label=\"Clock In\"/);
  assert.match(home,/label=\"Clock Out\"/);
  assert.match(home,/label=\"Start Break\"/);
  assert.match(home,/label=\"End Break\"/);
  assert.match(home,/text:\"Unpaid"/);
  assert.match(home,/text:\"Paid"/);
});

test("mobile client posts every punch to the authenticated shared endpoints",()=>{
  for(const endpoint of ["clock-in","clock-out","start-break","end-break"])assert.match(api,new RegExp(`/timekeeping/${endpoint}`));
  assert.match(api,/mobileClockInResponseSchema/);
  assert.match(api,/mobileEndBreakResponseSchema/);
});
