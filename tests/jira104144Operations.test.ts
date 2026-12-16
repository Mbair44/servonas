import test from "node:test";
import assert from "node:assert/strict";
import {electricalSnapshot,assessGenerator} from "../lib/electricalRequirements.ts";
import {electricalOperations,electricalPickupOperations,electricalCoverageLabel,reconcileOperationalElectrical} from "../lib/electricalOperations.ts";
import {canManageCustomers} from "../lib/access.ts";

test("delivery and pickup expose separate operational details",()=>{
 const snapshot=electricalSnapshot([{id:"b",name:"Castle",profile:{state:"powered",
  devices:[{kind:"blower",count:2,voltage:120,amps:5,startingAmps:10,runningWatts:600,startingWatts:1200}],
  internal_instructions:"Use the marked circuit",customer_instructions:"Provide an outlet"}}],
  [{inventoryItemId:"b",quantity:2}],true,"unsure");
 snapshot.generator={catalogId:"generator",quantity:1,specifications:null};
 const delivery=electricalOperations(snapshot).join("\n");
 const pickup=electricalPickupOperations(snapshot).join("\n");
 assert.match(delivery,/Required blowers: 4/);
 assert.match(delivery,/120 V/);
 assert.match(delivery,/Customer unsure/);
 assert.match(delivery,/Generator: Included/);
 assert.match(delivery,/coverage unverified/);
 assert.match(delivery,/Office electrical review required/);
 assert.match(delivery,/marked circuit/);
 assert.match(pickup,/Castle × 2/);
 assert.match(pickup,/Collect generator/);
 assert.doesNotMatch(pickup,/marked circuit/);
});

test("configuration roles and incomplete specifications",()=>{
 for(const role of ["owner","admin","manager"])assert.equal(canManageCustomers(role),true);
 for(const role of ["staff","technician",null])assert.equal(canManageCustomers(role),false);
 const snapshot=electricalSnapshot([{id:"legacy",power_outlets_required:null}],[{inventoryItemId:"legacy",quantity:1}]);
 assert.equal(snapshot.officeReview,true);
 assert.equal(assessGenerator(snapshot,null,1),"unknown");
});

test("coverage distinguishes customer power, unverified requests and approval",()=>{
 const snapshot=electricalSnapshot([{id:"mega",name:"Mega",profile:{state:"powered",devices:[]}}],
  [{inventoryItemId:"mega",quantity:2}],false,"electricity");
 assert.equal(electricalCoverageLabel(snapshot),"Generator not requested");
 assert.match(electricalCoverageLabel({...snapshot,generatorSelected:true}),/coverage unverified/);
 assert.equal(electricalCoverageLabel({...snapshot,generatorSelected:true,assessment:"sufficient",officeReview:false,approval:{approved:true}}),"Generator coverage approved");
 const reconciled=reconcileOperationalElectrical({...snapshot,generatorSelected:true,assessment:"sufficient",approval:{approved:true}},
  [{inventory_item_id:"mega",quantity:1}]);
 assert.equal(reconciled?.items[0].quantity,1);
 assert.equal(reconciled?.assessment,"unknown");
 assert.equal(reconciled?.approval,undefined);
});
