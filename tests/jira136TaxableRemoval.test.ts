import test from "node:test";
import assert from "node:assert/strict";
import {planStandaloneRemoval,recalculateRemainingTax} from "../lib/bookingManage/packageRemovalPreview.ts";

test("repeated partial removal traces the surviving standalone line to its original addition",()=>{
 const item={id:"item",inventory_item_id:"table",quantity:1,unit_price_cents:1000,created_at:"2026-12-23T12:00:00Z"};
 const input={item,direct:[{inventoryItemId:"table",quantity:1,unitPriceCents:1000}],
  items:[{inventoryItemId:"table",quantity:1}],quantity:1,
  allocations:[{booking_item_id:"item",quantity:1,allocated_rental_revenue_cents:1000,list_price_cents:1000}],
  taxLines:[{id:"rental_amendment:source:table",amountCents:700,discountCents:300,taxCents:58,taxable:true}],
  sources:[{id:"source",created_at:"2026-12-23T11:00:00Z",pricing_snapshot:{plan:{lines:[{inventoryItemId:"table",quantity:2,unitPriceCents:1000}]},
   deltaTaxLines:[{id:"rental_amendment:source:table"}]}}]};
 const plan=planStandaloneRemoval(input);
 assert.equal(plan.sourceAmendmentId,"source");
 assert.equal(plan.discountCents,300);
 assert.equal(plan.removedTaxCents,58);
 assert.throws(()=>planStandaloneRemoval({...input,sources:[...input.sources,...input.sources]}),/review/i);
 assert.throws(()=>planStandaloneRemoval({...input,item:{...item,created_at:"2026-12-23T10:00:00Z"}}),/review/i);
 assert.throws(()=>planStandaloneRemoval({...input,allocations:[{...input.allocations[0],allocated_rental_revenue_cents:900}]}),/review/i);
});
test("partial reductions preserve the discount and reject increased historical tax",async()=>{
 const settings={displayMode:"exclusive",calculationMethod:"automatic",taxEnabled:true} as Parameters<typeof recalculateRemainingTax>[0]["settings"];
 const old={id:"line",taxable:true,taxCode:"txcd_99999999",taxCents:116};
 const provider=async()=>({calculationId:"taxcalc_test",lines:[{id:"line",taxCents:58}]});
 const result=await recalculateRemainingTax({old,grossCents:1000,discountCents:300,settings,exempt:false,provider});
 assert.equal(result.line.amountCents,700);
 assert.equal(result.line.taxCents,58);
 await assert.rejects(()=>recalculateRemainingTax({old,grossCents:1000,discountCents:300,settings,exempt:false,
  provider:async()=>({calculationId:"taxcalc_test",lines:[{id:"line",taxCents:117}]})}),/review/i);
});
