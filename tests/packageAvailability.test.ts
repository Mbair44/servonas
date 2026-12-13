import assert from "node:assert/strict";
import test from "node:test";
import {summarizePackageAvailability} from "../lib/packageAvailability.ts";

test("package availability reports component capacity and limiting resources",()=>{
 const result=summarizePackageAvailability([
  {inventoryItemId:"tables",name:"Tables",required:4,stock:6,available:6},
  {inventoryItemId:"chairs",name:"Chairs",required:24,stock:48,available:24},
 ]);
 assert.deepEqual(result,{capacity:1,available:1,limiting:["Tables","Chairs"]});
});

test("package availability reports zero when a component has no remaining capacity",()=>{
 const result=summarizePackageAvailability([
  {inventoryItemId:"tables",name:"Tables",required:4,stock:6,available:2},
  {inventoryItemId:"chairs",name:"Chairs",required:24,stock:48,available:48},
 ]);
 assert.equal(result.capacity,1);
 assert.equal(result.available,0);
 assert.deepEqual(result.limiting,["Tables"]);
});
