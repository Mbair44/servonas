import test from "node:test";
import assert from "node:assert/strict";
import {applyConfirmedNonpoweredProfiles,electricalOperations,electricalPickupOperations,legacyElectricalSnapshot} from "../lib/electricalOperations.ts";
import {electricalSnapshot} from "../lib/electricalRequirements.ts";

test("explicit current nonpowered profile resolves unknown for display without modifying history",()=>{
 const saved=electricalSnapshot([{id:"chair",name:"Chair",profile:{state:"unknown",devices:[]}}],
  [{inventoryItemId:"chair",quantity:4}]);
 const display=applyConfirmedNonpoweredProfiles(saved,new Map([["chair","nonpowered"]]));
 assert.equal(saved.items[0].state,"unknown");
 assert.equal(display?.state,"nonpowered");
 assert.equal(display?.officeReview,false);
 assert.deepEqual(electricalOperations(display),[]);
 assert.deepEqual(electricalPickupOperations(display),[]);
});

test("unknown and mixed equipment still require review",()=>{
 const saved=electricalSnapshot([{id:"chair",profile:{state:"unknown",devices:[]}},
  {id:"other",profile:{state:"unknown",devices:[]}}],
  [{inventoryItemId:"chair",quantity:1},{inventoryItemId:"other",quantity:1}]);
 const display=applyConfirmedNonpoweredProfiles(saved,new Map([["chair","nonpowered"],["other","unknown"]]));
 assert.equal(display?.state,"unknown");
 assert.equal(display?.officeReview,true);
 assert.match(electricalOperations(display).join(" "),/Power unknown/);
});

test("legacy listing outlets do not imply verified load or requested generator",()=>{
 const display=legacyElectricalSnapshot([{inventory_item_id:"mega",quantity:1,
  inventory_items:{name:"Mega",power_outlets_required:2}}],"electricity",false);
 const text=electricalOperations(display).join(" ");
 assert.match(text,/2 legacy outlet/);
 assert.match(text,/Device load specifications unverified/);
 assert.match(text,/Generator not requested/);
 assert.doesNotMatch(text,/coverage approved|Generator requested/);
});
