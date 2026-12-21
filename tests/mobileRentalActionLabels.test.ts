import test from "node:test";
import assert from "node:assert/strict";
import {rentalActionLabel} from "../apps/mobile/lib/rental-action-labels";
test("action labels describe transitions independently of current status",()=>{
  assert.equal(rentalActionLabel("dispatched","delivery"),"Dispatch delivery");
  assert.equal(rentalActionLabel("en_route","pickup"),"Mark pickup en route");
  assert.equal(rentalActionLabel("arrived","delivery"),"Mark delivery arrived");
  assert.equal(rentalActionLabel("in_progress","pickup"),"Start pickup");
  assert.equal(rentalActionLabel("completed","pickup"),"Complete pickup");
  assert.equal(rentalActionLabel("completed","delivery"),"Complete delivery");
  assert.equal(rentalActionLabel("confirmed"),"Confirm job");
  assert.equal(rentalActionLabel("canceled"),"Cancel job");
  assert.equal(rentalActionLabel("declined"),"Decline job");
  assert.equal(rentalActionLabel("unknown"),"Review next action");
});
