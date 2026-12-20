import assert from "node:assert/strict";
import test from "node:test";
import {bookingPickerTime} from "../apps/mobile/lib/bookingPickerTime.ts";
import {addRentalMinutes} from "../packages/shared/src/rental-schedule.ts";

test("native time selections produce schedule-compatible times in the business timezone", () => {
  for (const [instant, expected] of [
    ["2026-06-16T07:00:00Z", "00:00"],
    ["2026-06-16T19:05:00Z", "12:05"],
    ["2026-06-17T02:30:00Z", "19:30"],
  ]) {
    const time = bookingPickerTime(new Date(instant), "America/Phoenix");
    assert.equal(time, expected);
    assert.doesNotThrow(() => addRentalMinutes({eventDate:"2026-06-16",eventStartTime:time}, 240));
  }
});
