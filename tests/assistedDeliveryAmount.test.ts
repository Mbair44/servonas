import {test} from "node:test";
import assert from "node:assert/strict";
import {resolveAssistedDeliveryAmount} from "../lib/assistedDeliveryAmount.ts";

test("automatic delivery pricing overrides the submitted amount, including free delivery",()=>{
 const manual=()=>{throw new Error("Manual amount should not be read");};
 assert.equal(resolveAssistedDeliveryAmount({eligible:true,requiresQuote:false,feeCents:1250},manual),1250);
 assert.equal(resolveAssistedDeliveryAmount({eligible:true,requiresQuote:false,feeCents:0},manual),0);
});
test("delivery outside the service area cannot be booked with a manual fee",()=>{
 assert.throws(()=>resolveAssistedDeliveryAmount({eligible:false,requiresQuote:true,feeCents:0},()=>0),/custom delivery quote/);
 assert.throws(()=>resolveAssistedDeliveryAmount({eligible:false,requiresQuote:false,feeCents:0},()=>0),/outside the delivery area/);
});
test("manual fee remains available when delivery pricing is disabled",()=>{
 assert.equal(resolveAssistedDeliveryAmount(null,()=>850),850);
});
