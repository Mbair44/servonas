import test from "node:test";
import assert from "node:assert/strict";
import {isStandaloneFurnitureCategory} from "../lib/standaloneFurnitureEligibility.ts";

test("standalone package checkout accepts the production Tables & Chairs category",()=>{
 assert.equal(isStandaloneFurnitureCategory("Tables & Chairs"),true);
 assert.equal(isStandaloneFurnitureCategory("Furniture"),true);
 assert.equal(isStandaloneFurnitureCategory("Inflatable"),false);
});
