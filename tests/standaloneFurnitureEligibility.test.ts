import test from "node:test";
import assert from "node:assert/strict";
import {isStandaloneFurnitureCategory,isStandaloneFurnitureQuote,isStandalonePackageQuote} from "../lib/standaloneFurnitureEligibility.ts";

test("standalone package checkout accepts the production Tables & Chairs category",()=>{
 assert.equal(isStandaloneFurnitureCategory("Tables & Chairs"),true);
 assert.equal(isStandaloneFurnitureCategory("Furniture"),true);
 assert.equal(isStandaloneFurnitureCategory("Inflatable"),false);
});
test("standalone eligibility validates authoritative package component categories",()=>{
 for(const category of ["Tables & Chairs","Furniture","TABLES AND CHAIRS","tables & chairs","Furniture","Tables & Chairs","Furniture"])
  assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[{inventoryItemId:"item",category}]}]),true);
 assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[{category:"Inflatable"}]}]),false);
 assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[]}]),false);
 assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[{}]}]),false);
 assert.equal(isStandaloneFurnitureQuote([{kind:"package",components:[{category:"Furniture"}]},{kind:"rental",category:"Inflatable"}]),false);
});
test("a canonical package containing an inflatable remains standalone while a separate rental is mixed",()=>{
 const birthday=[{kind:"package",components:[{inventoryItemId:"table",category:"Tables"},{inventoryItemId:"inflatable",category:"Inflatables"}]}];
 assert.equal(isStandalonePackageQuote(birthday),true);
 assert.equal(isStandaloneFurnitureQuote(birthday),false);
 assert.equal(isStandalonePackageQuote([...birthday,{kind:"rental",id:"other-inflatable",category:"Inflatables"}]),false);
 assert.equal(isStandalonePackageQuote([{kind:"package",components:[]}]),false);
});
