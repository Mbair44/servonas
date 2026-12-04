import assert from "node:assert/strict";
import test from "node:test";
import {defaultRentalSchedule,validateRentalSchedule} from "../packages/shared/src/index.ts";

const rules={minimumNoticeHours:0,maximumDaysAhead:365,rentalDurationMinutes:240,standardRentalHours:24,allowMultiDayRentals:true,maxRentalDays:3};
const now=new Date("2026-06-15T16:00:00.000Z");

test("rental schedule defaults use the business timezone, configured opening time, and rental duration",()=>{
 const value=defaultRentalSchedule({timeZone:"America/Phoenix",rules,availability:[{weekday:1,start_time:"09:00:00",end_time:"17:00:00"}],now});
 assert.deepEqual(value,{eventDate:"2026-06-15",eventStartTime:"09:00",pickupDate:"2026-06-15",pickupTime:"13:00"});
});
test("rental schedule rejects past dates, reversed windows, disallowed multi-day windows, and excessive duration",()=>{
 assert.match(validateRentalSchedule({eventDate:"2016-06-15",eventStartTime:"09:00",pickupDate:"2016-06-15",pickupTime:"13:00"},rules,"America/Phoenix",now)!,/Past rental/);
 assert.match(validateRentalSchedule({eventDate:"2026-06-16",eventStartTime:"13:00",pickupDate:"2026-06-16",pickupTime:"09:00"},rules,"America/Phoenix",now)!,/Pickup must be after/);
 assert.match(validateRentalSchedule({eventDate:"2026-06-16",eventStartTime:"09:00",pickupDate:"2026-06-17",pickupTime:"09:00"},{...rules,allowMultiDayRentals:false},"America/Phoenix",now)!,/does not allow multi-day/);
 assert.match(validateRentalSchedule({eventDate:"2026-06-16",eventStartTime:"09:00",pickupDate:"2026-06-20",pickupTime:"09:00"},rules,"America/Phoenix",now)!,/limited to 3 days/);
});
