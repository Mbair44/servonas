import assert from "node:assert/strict";
import {test} from "node:test";
import {formatBusinessDate} from "../lib/businessDate";

test("invitation expiry uses the business calendar date",()=>{
 const expiration="2026-12-15T02:30:00.000Z";
 assert.equal(formatBusinessDate(expiration,"America/Phoenix"),"Dec 14, 2026");
 assert.equal(formatBusinessDate(expiration,"America/New_York"),"Dec 14, 2026");
 assert.equal(formatBusinessDate(expiration,"UTC"),"Dec 15, 2026");
});
