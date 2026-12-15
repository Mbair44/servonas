import {eligibleSetupProducts} from "../lib/rentalSetupService";
import assert from "node:assert/strict";
import test from "node:test";
import {quoteSetupAmendment,preserveAcceptedSetupBaseline} from "../lib/bookingManage/setupAmendment";

const rule={enabled:true,name:"Setup",description:null,minimumChargeCents:1500,pricesByCategory:{Tables:300,Chairs:50},productOverrides:{}} as const;
const equipment=[{inventoryItemId:"table",category:"Tables",quantity:4},{inventoryItemId:"chair",category:"Chairs",quantity:24}] as const;
const actor={userId:"owner",role:"owner" as const};
test("partial setup removal recalculates the minimum once",()=>{const q=quoteSetupAmendment({rule,equipment,originalSelectedProductIds:["table","chair"],proposedSelectedProductIds:["table"],originalFeeCents:2400,actor});assert.equal(q.proposed.rawServiceSubtotalCents,1200);assert.equal(q.proposed.minimumChargeAdjustmentCents,300);assert.equal(q.proposed.feeCents,1500);assert.equal(q.reductionCents,900);assert.equal(q.acceptanceRequired,true);});
test("removing all setup removes the minimum",()=>{const q=quoteSetupAmendment({rule,equipment,originalSelectedProductIds:["table","chair"],proposedSelectedProductIds:[],originalFeeCents:2400,actor});assert.equal(q.proposed.feeCents,0);assert.equal(q.proposed.minimumChargeAdjustmentCents,0);assert.equal(q.reductionCents,2400);});
test("complimentary override requires role and reason",()=>{const complimentary={...rule,productOverrides:{table:0}};assert.throws(()=>quoteSetupAmendment({rule:complimentary,equipment,originalSelectedProductIds:["table"],proposedSelectedProductIds:["table"],originalFeeCents:1500,actor:{userId:"staff",role:"staff"}}),/owners and administrators/);assert.throws(()=>quoteSetupAmendment({rule:complimentary,equipment,originalSelectedProductIds:["table"],proposedSelectedProductIds:["table"],originalFeeCents:1500,actor,complimentaryReason:""}),/reason is required/);});

test("setup preview compares against saved historical setup prices after catalog rates change",()=>{const proposed=quoteSetupAmendment({rule,equipment,originalSelectedProductIds:[],proposedSelectedProductIds:["table"],originalFeeCents:2400,actor});const result=preserveAcceptedSetupBaseline({quote:proposed,originalFeeCents:2400,originalEquipment:[{key:"table",quantity:4,rate:500},{key:"chair",quantity:24,rate:16}],originalSelectedIds:["table","chair"],proposedSelectedIds:["table"]});assert.equal(result.original.rawServiceSubtotalCents,2384);assert.equal(result.original.minimumChargeAdjustmentCents,16);assert.equal(result.rawDifferenceCents,-1184);assert.equal(result.minimumAdjustmentDifferenceCents,284);assert.equal(result.feeDifferenceCents,-900);assert.equal(result.acceptanceRequired,true);});
test("unchanged saved setup selection does not demand a redundant acceptance",()=>{const proposed=quoteSetupAmendment({rule,equipment,originalSelectedProductIds:[],proposedSelectedProductIds:["table","chair"],originalFeeCents:2400,actor});const result=preserveAcceptedSetupBaseline({quote:proposed,originalFeeCents:2400,originalEquipment:[{key:"table",quantity:4,rate:300},{key:"chair",quantity:24,rate:50}],originalSelectedIds:["table","chair"],proposedSelectedIds:["chair","table"]});assert.equal(result.acceptanceRequired,false);});

test("bookings without setup can add either or both priced products",()=>{
 for(const [selected,expected] of [[['table'],1500],[['chair'],1500],[['table','chair'],2400]] as const){
  const q=quoteSetupAmendment({rule,equipment,originalSelectedProductIds:[],proposedSelectedProductIds:selected,originalFeeCents:0,actor});
  assert.equal(q.additionalAmountDueCents,expected);
  assert.equal(q.acceptanceRequired,true);
 }
});

test("eligibility honors category rates, product overrides and exclusions",()=>{
 const eligible=eligibleSetupProducts({...rule,productOverrides:{table:0,blocked:null}},[...equipment,{inventoryItemId:"blocked",category:"Tables",quantity:1}]);
 assert.deepEqual(eligible.map(row=>[row.inventoryItemId,row.unitRateCents]),[["table",0],["chair",50]]);
});
