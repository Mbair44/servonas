import assert from "node:assert/strict";
import test from "node:test";
import { parseBookingTime, serializeBookingTime } from "../apps/mobile/lib/bookingTimeSelection.ts";
import { addRentalMinutes } from "../packages/shared/src/rental-schedule.ts";

test("all booking minutes round trip without native date conversion", () => {
  for (let minute = 0; minute < 1440; minute++) {
    const time = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
    const result = serializeBookingTime(parseBookingTime(time));
    assert.equal(result, time);
    assert.doesNotThrow(() => addRentalMinutes({ eventDate: "2026-06-16", eventStartTime: result! }, 240));
  }
});

test("invalid input is rejected before updating the schedule", () => {
  assert.equal(serializeBookingTime({ hour: "13", minute: "00", period: "PM" }), null);
  assert.equal(serializeBookingTime({ hour: "9", minute: "60", period: "AM" }), null);
  assert.equal(serializeBookingTime({ hour: "", minute: "00", period: "AM" }), null);
  assert.equal(serializeBookingTime({ hour: "12", minute: "0", period: "AM" }), "00:00");
  assert.equal(serializeBookingTime({ hour: "12", minute: "0", period: "PM" }), "12:00");
});
