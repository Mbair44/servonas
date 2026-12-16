import test from "node:test";
import assert from "node:assert/strict";
import {packageSetupRestricted} from "../lib/packageSetupRestriction.ts";

test("package setup eligibility follows the persisted tenant setting and fails closed",()=>{
 assert.equal(packageSetupRestricted(false),true);
 assert.equal(packageSetupRestricted(null),true);
 assert.equal(packageSetupRestricted(undefined),true);
 assert.equal(packageSetupRestricted(true),false);
});
