import assert from "node:assert/strict";
import test from "node:test";
import {summarizeTimecard,tenantMidnight,timecardQueryBounds,type PersistedShift,type TimecardPeriod} from "../lib/timecardCalculations.ts";

const settings={time_zone:"America/Phoenix",workweek_start_day:1,workweek_start_time:"00:00",weekly_overtime_threshold_minutes:480};
const period:TimecardPeriod={id:"period",starts_on:"2026-01-07",ends_on:"2026-01-20"};
const shift=(clock_in_at:string,clock_out_at:string,breaks:PersistedShift["time_breaks"]=[])=>({clock_in_at,clock_out_at,status:"closed",time_breaks:breaks});

test("tenant-local timecards split a shift and breaks at pay-period boundaries",()=>{
 const edgePeriod:TimecardPeriod={id:"edge",starts_on:"2026-01-05",ends_on:"2026-01-18"};
 const summary=summarizeTimecard([shift("2026-01-05T06:30:00Z","2026-01-05T08:30:00Z",[
  {started_at:"2026-01-05T06:45:00Z",ended_at:"2026-01-05T07:15:00Z",paid:false,status:"closed"},
  {started_at:"2026-01-05T07:15:00Z",ended_at:"2026-01-05T07:45:00Z",paid:true,status:"closed"},
 ])],edgePeriod,settings);
 assert.equal(summary.totalPayableSeconds,4500);
 assert.equal(summary.paidBreakSeconds,1800);
 assert.equal(summary.unpaidBreakSeconds,900);
 assert.equal(summary.visibleShifts.length,1);
});

test("complete workweeks allocate regular and overtime before filtering the selected period",()=>{
 const summary=summarizeTimecard([
  shift("2026-01-05T15:00:00Z","2026-01-05T22:00:00Z"),
  shift("2026-01-07T15:00:00Z","2026-01-07T18:00:00Z"),
  shift("2026-01-08T15:00:00Z","2026-01-08T16:00:00Z"),
 ],period,{...settings,weekly_overtime_threshold_minutes:480});
 assert.equal(summary.totalPayableSeconds,14400);
 assert.equal(summary.regularSeconds,3600);
 assert.equal(summary.overtimeSeconds,10800);
 assert.equal(summary.regularSeconds+summary.overtimeSeconds,summary.totalPayableSeconds);
 assert.equal(summary.workweeks[0].totalSeconds,14400);
});

test("multiple shifts, overnight records, open records, and legacy periods remain consistent",()=>{
 const legacy:TimecardPeriod={id:"legacy",starts_on:"2026-01-05",ends_on:"2026-01-18",schedule_revision_id:null};
 const shifts=[shift("2026-01-06T05:00:00Z","2026-01-06T09:00:00Z"),shift("2026-01-06T16:00:30Z","2026-01-06T17:00:45Z"),{clock_in_at:"2026-01-10T16:00:00Z",clock_out_at:null,status:"open",time_breaks:[{started_at:"2026-01-10T17:00:00Z",ended_at:null,paid:false,status:"open"}]}];
 const summary=summarizeTimecard(shifts,legacy,settings);
 assert.equal(summary.totalPayableSeconds,18015);
 assert.ok(summary.issues.includes("Open shift"));
 assert.ok(summary.issues.includes("Open break"));
 assert.equal(summary.config.timeZone,"America/Phoenix");
});

test("schedule snapshots override current settings and DST keeps elapsed seconds",()=>{
 const snapshot:TimecardPeriod={id:"snapshot",starts_on:"2026-03-08",ends_on:"2026-03-21",schedule_revision_id:"revision",pay_period_schedule_revisions:{time_zone:"America/New_York",workweek_start_day:0,workweek_start_time:"00:00"}};
 const summary=summarizeTimecard([shift("2026-03-08T06:30:00Z","2026-03-08T08:30:00Z")],snapshot,settings);
 assert.equal(summary.config.timeZone,"America/New_York");
 assert.equal(summary.totalPayableSeconds,7200);
 assert.equal(tenantMidnight("2026-03-08","America/New_York"),"2026-03-08T05:00:00.000Z");
 assert.equal(timecardQueryBounds(snapshot,settings).periodStart,"2026-03-08T05:00:00.000Z");
});
