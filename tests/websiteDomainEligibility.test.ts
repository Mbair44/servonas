import test from "node:test";
import assert from "node:assert/strict";
import {verifiedWebsiteBinding} from "../lib/websiteDomainEligibility.ts";
test("domain resolution requires one published and connected binding",()=>{
 const valid={status:"published",domain_status:"connected"};
 assert.equal(verifiedWebsiteBinding([valid]),valid);
 assert.equal(verifiedWebsiteBinding([{...valid,domain_status:"pending_verification"}]),null);
 assert.equal(verifiedWebsiteBinding([{...valid,status:"draft"}]),null);
 assert.equal(verifiedWebsiteBinding([valid,valid]),null);
 assert.equal(verifiedWebsiteBinding([]),null);
});
