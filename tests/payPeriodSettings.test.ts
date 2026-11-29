import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {previewPayPeriods,scheduleConflictMessage,validatePayPeriodDraft,type PayPeriodDraft} from "../lib/payPeriodSchedule.ts";

const draft=(cadence:PayPeriodDraft["cadence"],anchorDate="2026-01-05"):PayPeriodDraft=>({cadence,anchorDate,effectiveStartDate:"2026-01-05",paydayOffsetDays:5});

test("pay-period previews match weekly biweekly semimonthly and monthly calendar rules",()=>{
 assert.deepEqual(previewPayPeriods(draft("weekly"))[0],{startsOn:"2026-01-05",endsOn:"2026-01-11",scheduledPayday:"2026-01-16"});
 assert.deepEqual(previewPayPeriods(draft("biweekly"))[1],{startsOn:"2026-01-19",endsOn:"2026-02-01",scheduledPayday:"2026-02-06"});
 assert.deepEqual(previewPayPeriods({...draft("semimonthly","2024-02-01"),effectiveStartDate:"2024-02-16"})[0],{startsOn:"2024-02-16",endsOn:"2024-02-29",scheduledPayday:"2024-03-05"});
 assert.deepEqual(previewPayPeriods({...draft("monthly","2024-02-01"),effectiveStartDate:"2024-02-10"})[0],{startsOn:"2024-02-01",endsOn:"2024-02-29",scheduledPayday:"2024-03-05"});
});

test("schedule configuration rejects invalid anchors offsets and retroactive persisted-period changes",()=>{
 assert.match(validatePayPeriodDraft({...draft("monthly","2026-01-02"),paydayOffsetDays:367})[0],/whole number/);
 assert.ok(validatePayPeriodDraft({...draft("semimonthly","2026-01-16")}).some(error=>/first day/.test(error)));
 assert.match(scheduleConflictMessage(draft("weekly"),[{starts_on:"2026-01-05",ends_on:"2026-01-18"}])??"",/run through 2026-01-18/);
 assert.equal(scheduleConflictMessage({...draft("weekly"),effectiveStartDate:"2026-01-19"},[{starts_on:"2026-01-05",ends_on:"2026-01-18"}]),null);
});

test("pay-period settings UI is owner/admin guarded and deliberately has no unsafe save path",()=>{
 const page=readFileSync("app/app/[businessSlug]/time-clock/pay-periods/page.tsx","utf8"),form=readFileSync("components/PayPeriodScheduleForm.tsx","utf8"),cards=readFileSync("app/app/[businessSlug]/timecards/page.tsx","utf8");
 assert.match(page,/canManageBusiness/);
 assert.match(page,/\.eq\("business_id",business\.id\)/);
 assert.match(form,/Preview — next three pay periods/);
 assert.match(form,/Saving is not enabled yet/);
 assert.doesNotMatch(`${page}${form}`,/\.insert\(|\.update\(|\.rpc\(/);
 assert.match(cards,/Set Up Pay Periods/);
});
