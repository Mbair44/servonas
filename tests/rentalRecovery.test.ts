import test from "node:test";
import assert from "node:assert/strict";
import {inventoryInvestment,packageEquipmentCost,rentalRecovery} from "../lib/rentalRecovery.ts";

test("quantity-based cost and full-stock cycles use current group investment",()=>{
 assert.deepEqual(rentalRecovery(120000,0,60*250),{remaining:120000,percent:0,cycles:8});
 assert.deepEqual(rentalRecovery(120000,30000,60*250),{remaining:90000,percent:25,cycles:6});
 assert.equal(rentalRecovery(100,0,0).cycles,null);
 assert.equal(rentalRecovery(null,0,100).remaining,null);
});

test("package equipment uses physical mapped units and counts inventory investment once",()=>{
 const chair={id:"chair",purchase_cost_cents:120000,stock_quantity:60};
 const table={id:"table",purchase_cost_cents:60000,stock_quantity:10};
 const listing={id:"listing",physicalRequirements:[{id:"table",quantity:2}]};
 const rows=[{id:"listing",quantity:1},{id:"chair",quantity:12}];
 assert.equal(packageEquipmentCost(rows,[chair,table,listing]),36000);
 assert.equal(rentalRecovery(36000,0,4500).cycles,8);
 assert.equal(packageEquipmentCost(rows,[{...chair,purchase_cost_cents:null},table,listing]),null);
 assert.deepEqual(inventoryInvestment([chair,chair,table,{id:"listing",purchase_cost_cents:999}],new Set(["chair","table"])),{known:180000,missing:0});
});
