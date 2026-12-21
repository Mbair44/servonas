import test from "node:test";
import assert from "node:assert/strict";
import type {BookingListItem} from "../packages/shared/src/mobile-api/bookingList";
import {addCalendarDays,calendarDays,monthGrid,monthWindow,shiftCalendarMonth} from "../apps/mobile/lib/booking-calendar";
import {defaultBookingFilters} from "../apps/mobile/lib/booking-list-state";
const booking:BookingListItem={id:"a",number:1,jobId:null,jobNumber:null,customer:"Example",status:"confirmed",product:"Slide",additionalProducts:0,
  startsAt:"2026-03-08T05:00:00Z",endsAt:"2026-03-10T04:00:00Z",operations:[
    {type:"delivery",status:"scheduled",startsAt:"2026-03-08T06:00:00Z",endsAt:null,employees:["Alex"],employeeIds:["a"]},
    {type:"pickup",status:"scheduled",startsAt:"2026-03-10T05:00:00Z",endsAt:null,employees:[],employeeIds:[]}]};
test("calendar arithmetic handles leap days and month boundaries independently of DST",()=>{
  assert.equal(addCalendarDays("2028-02-28",1),"2028-02-29");
  assert.equal(shiftCalendarMonth("2026-12-31",1),"2027-01-01");
  assert.deepEqual(monthWindow("2026-02-20"),{from:"2026-02-01",to:"2026-02-28"});
  assert.equal(monthGrid("2026-03-01").length,35);
});
test("unique bookings cover rental days and separately scheduled operations across DST",()=>{
  const days=calendarDays([booking,booking],"2026-03-08","2026-03-11","America/New_York",defaultBookingFilters());
  assert.equal(days.get("2026-03-08")?.bookings.size,1);
  assert.equal(days.get("2026-03-09")?.entries[0].operation,null);
  assert.equal(days.get("2026-03-10")?.pickups,1);
  assert.equal(days.get("2026-03-11")?.bookings.size,0);
});
test("operation and assignment filters stay independent",()=>{
  const days=calendarDays([booking],"2026-03-08","2026-03-10","America/New_York",{...defaultBookingFilters(),unassigned:true,operation:"pickup"});
  assert.equal(days.get("2026-03-08")?.bookings.size,0);
  assert.equal(days.get("2026-03-10")?.entries[0].operation?.type,"pickup");
  const assigned=calendarDays([booking],"2026-03-08","2026-03-10","America/New_York",{...defaultBookingFilters(),employee:"a"});
  assert.equal(assigned.get("2026-03-08")?.deliveries,1);
  assert.equal(assigned.get("2026-03-10")?.bookings.size,0);
});
