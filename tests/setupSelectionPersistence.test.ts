import test from "node:test";
import assert from "node:assert/strict";
import {setupEquipmentEligibilityKey,reconcileRestrictedSetupSelection} from "../lib/setupSelectionFreshness.ts";
import {packageQuoteSetupFields} from "../lib/packageCheckoutDisplay.ts";

const table="00000000-0000-4000-8000-000000000001";
const chair="00000000-0000-4000-8000-000000000002";
const packageEquipment=[{id:table,quantity:4},{id:chair,quantity:24}];

test("enabled package setup survives selection and pricing refreshes, then reaches checkout",()=>{
 const eligibilityKey=setupEquipmentEligibilityKey(packageEquipment,false);
 assert.equal(setupEquipmentEligibilityKey([...packageEquipment].reverse(),false),eligibilityKey);
 const selected=[table,chair];
 assert.deepEqual(reconcileRestrictedSetupSelection({selectedProductIds:selected,setupSelected:true,currentEquipmentIds:packageEquipment.map(item=>item.id),packageSetupRestricted:false}),{productIds:selected,setupSelected:true});
 assert.deepEqual(packageQuoteSetupFields(true,true,selected,true),{setupSelected:true,setupProductIds:selected});
 assert.equal(setupEquipmentEligibilityKey(packageEquipment,false),eligibilityKey);
});

test("equipment removal or disabled package eligibility changes the reconciliation basis",()=>{
 const original=setupEquipmentEligibilityKey(packageEquipment,false);
 assert.notEqual(setupEquipmentEligibilityKey([{id:chair,quantity:24}],false),original);
 assert.notEqual(setupEquipmentEligibilityKey(packageEquipment,true),original);
 assert.deepEqual(reconcileRestrictedSetupSelection({selectedProductIds:[table,chair],setupSelected:true,currentEquipmentIds:[chair],packageSetupRestricted:false}),{productIds:[chair],setupSelected:true});
 assert.deepEqual(reconcileRestrictedSetupSelection({selectedProductIds:[table],setupSelected:true,currentEquipmentIds:[],packageSetupRestricted:true}),{productIds:[],setupSelected:false});
});
