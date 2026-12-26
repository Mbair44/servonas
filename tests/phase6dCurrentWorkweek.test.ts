import test from "node:test";
import assert from "node:assert/strict";
import {workweek} from "../lib/timekeeping.ts";

const settings={timeZone:"America/Phoenix",workweekStartDay:1,workweekStartTime:"00:00:00",weeklyOvertimeThresholdSeconds:144000};

test("Arizona workweek changes at local Monday midnight",()=>{
  assert.equal(workweek("2026-12-21T06:59:59Z",settings),"2026-12-14");
  assert.equal(workweek("2026-12-21T07:00:00Z",settings),"2026-12-21");
});

test("configured workweek start time is respected",()=>{
  assert.equal(workweek("2026-12-21T14:59:59Z",{...settings,workweekStartTime:"08:00:00"}),"2026-12-14");
  assert.equal(workweek("2026-12-21T15:00:00Z",{...settings,workweekStartTime:"08:00:00"}),"2026-12-21");
});
