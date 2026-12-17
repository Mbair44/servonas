import test from "node:test";
import assert from "node:assert/strict";
import {isStandaloneFurnitureCategory,isStandaloneFurnitureQuote} from "../lib/standaloneFurnitureEligibility.ts";

test("standalone package checkout accepts the production Tables & Chairs category",()=>{
 assert.equal(isStandaloneFurnitureCategory("Tables & Chairs"),true);
 assert.equal(isStandaloneFurnitureCategory("Furniture"),true);
 assert.equal(isStandaloneFurnitureCategory("Inflatable"),false);
});

test("standalone eligibility validates authoritative package component categories",()=>{
 const packages=["Tables & Chairs","Furniture","TABLES AND CHAIRS","tables & chairs","Furniture","Tables & Chairs","Furniture"];
 for(const category of packages)assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[{inventoryItemId:"item",category}]}]),true);
 assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[{category:"Inflatable"}]}]),false);
 assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[]}]),false);
 assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[{}]}]),false);
 assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[{category:"Furniture"}]},{kind:"rental",category:"Inflatable"}]),false);
});
