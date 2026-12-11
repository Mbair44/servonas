import assert from "node:assert/strict";
import test from "node:test";
import {quoteSetupAmendment} from "../lib/bookingManage/setupAmendment";

const rule={enabled:true,name:"Setup",description:null,minimumChargeCents:1500,pricesByCategory:{Tables:300,Chairs:50},productOverrides:{}} as const;
const equipment=[{inventoryItemId:"table",category:"Tables",quantity:4},{inventoryItemId:"chair",category:"Chairs",quantity:24}] as const;
const actor={userId:"owner",role:"owner" as const};
test("partial setup removal recalculates the minimum once",()=>{const q=quoteSetupAmendment({rule,equipment,originalSelectedProductIds:["table","chair"],proposedSelectedProductIds:["table"],originalFeeCents:2400,actor});assert.equal(q.proposed.rawServiceSubtotalCents,1200);assert.equal(q.proposed.minimumChargeAdjustmentCents,300);assert.equal(q.proposed.feeCents,1500);assert.equal(q.reductionCents,900);assert.equal(q.acceptanceRequired,true);});
test("removing all setup removes the minimum",()=>{const q=quoteSetupAmendment({rule,equipment,originalSelectedProductIds:["table","chair"],proposedSelectedProductIds:[],originalFeeCents:2400,actor});assert.equal(q.proposed.feeCents,0);assert.equal(q.proposed.minimumChargeAdjustmentCents,0);assert.equal(q.reductionCents,2400);});
test("complimentary override requires role and reason",()=>{const complimentary={...rule,productOverrides:{table:0}};assert.throws(()=>quoteSetupAmendment({rule:complimentary,equipment,originalSelectedProductIds:["table"],proposedSelectedProductIds:["table"],originalFeeCents:1500,actor:{userId:"staff",role:"staff"}}),/owners and administrators/);assert.throws(()=>quoteSetupAmendment({rule:complimentary,equipment,originalSelectedProductIds:["table"],proposedSelectedProductIds:["table"],originalFeeCents:1500,actor,complimentaryReason:""}),/reason is required/);});
