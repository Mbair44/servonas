import assert from "node:assert/strict";
import test from "node:test";
import {evaluateCapability} from "../lib/entitlements/evaluate.ts";
import type {CapabilityCode} from "../lib/entitlements/catalog.ts";

const at=new Date("2026-12-21T12:00:00Z");
const basic:CapabilityCode[]=["team_management","employee_invitations","mobile_app","csv_inventory_import","csv_customer_import"];
const growth:CapabilityCode[]=["timekeeping","ai_assisted_imports","ai_assistant","marketing_integrations"];
const scale:CapabilityCode[]=["advanced_team_permissions","advanced_marketing_analytics"];
test("approved feature assignments, expiry and suspension",()=>{
 for(const tier of ["starter","growth","scale","pilot"]){
  const row={id:"test",entitlement_key:tier,status:"active",starts_at:"2026-01-01",ends_at:null};
  for(const feature of [...basic,...growth,...scale]){
   const expected=basic.includes(feature)||tier==="pilot"||tier==="scale"||(tier==="growth"&&growth.includes(feature));
   assert.equal(evaluateCapability(row,feature,at).allowed,expected,`${tier}: ${feature}`);
   assert.equal(evaluateCapability({...row,status:"suspended"},feature,at).allowed,false);
   assert.equal(evaluateCapability({...row,ends_at:"2026-12-01"},feature,at).allowed,false);
  }
 }
});
