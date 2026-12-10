import test from "node:test";
import assert from "node:assert/strict";
import {effectiveFulfillmentRevision} from "../lib/bookingManage/fulfillmentProjection.ts";

test("only applied fulfillment revisions affect active instructions",()=>{
 const result=effectiveFulfillmentRevision([{status:"staged",created_at:"2026-12-10",fulfillment_snapshot:{setup:["staged"]}},{status:"applied",created_at:"2026-12-09",fulfillment_snapshot:{setup:["active"]}},{status:"expired",created_at:"2026-12-11",fulfillment_snapshot:{setup:["expired"]}}]);
 assert.deepEqual(result?.fulfillment_snapshot,{setup:["active"]});
});
