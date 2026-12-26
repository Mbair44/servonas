import test from "node:test";
import assert from "node:assert/strict";
import {planStandaloneRemoval} from "./packageRemovalPreview.ts";
import {packageWebEditorEnabled} from "./packageAmendmentGate.ts";
const input={
 item:{id:"item",inventory_item_id:"product",quantity:4,unit_price_cents:250,created_at:"2030-01-02T00:00:00Z"},
 direct:[{inventoryItemId:"product",quantity:4,unitPriceCents:250}],
 items:[{inventoryItemId:"product",quantity:4}],
 taxLines:[{id:"amendment:product",amountCents:700,discountCents:300,taxCents:0,taxable:false}],
 allocations:[{booking_item_id:"item",quantity:4,allocated_rental_revenue_cents:1000,list_price_cents:1000}],
 sources:[{id:"source",created_at:"2030-01-01T00:00:00Z",pricing_snapshot:{
  plan:{lines:[{inventoryItemId:"product",quantity:4,unitPriceCents:250}]},
  deltaTaxLines:[{id:"amendment:product",taxCents:0,taxable:false}]}}],
 quantity:2,
};
test("partial removal preserves historical unit and discount allocation",()=>{
 assert.deepEqual(planStandaloneRemoval(input),{inventoryItemId:"product",bookingItemId:"item",sourceAmendmentId:"source",
  taxLineId:"amendment:product",beforeQuantity:4,quantity:2,unitPriceCents:250,grossCents:500,discountCents:150,netCents:350,removedTaxCents:0});
});
test("package quantities, taxable lines and ambiguous sources are protected",()=>{
 assert.throws(()=>planStandaloneRemoval({...input,items:[{inventoryItemId:"product",quantity:3}]}));
 assert.equal(planStandaloneRemoval({...input,taxLines:[{...input.taxLines[0],taxable:true}]}).removedTaxCents,0);
 assert.throws(()=>planStandaloneRemoval({...input,sources:[...input.sources,...input.sources]}));
 assert.throws(()=>planStandaloneRemoval({...input,quantity:5}));
 assert.throws(()=>planStandaloneRemoval({...input,quantity:-1}));
});
test("web editor requires all gates and explicit tenant scope",()=>{
 const env={JIRA136_PACKAGE_BUSINESS_ID:"tenant-a",JIRA136_PACKAGE_PREVIEW_ENABLED:"true",JIRA136_PACKAGE_COMMIT_ENABLED:"true",JIRA136_WEB_EDITOR_ENABLED:"true"};
 assert.equal(packageWebEditorEnabled("tenant-a",env),true);
 assert.equal(packageWebEditorEnabled("tenant-b",env),false);
 assert.equal(packageWebEditorEnabled("tenant-b",{...env,JIRA136_PACKAGE_BUSINESS_ID:"*"}),true);
 assert.equal(packageWebEditorEnabled("tenant-a",{...env,JIRA136_PACKAGE_COMMIT_ENABLED:"false"}),false);
});

test("original standalone taxable line requires matching allocation and saved tax",()=>{
 const original={...input,direct:input.direct, sources:[],taxLines:[{id:"product",amountCents:700,discountCents:300,taxCents:58,taxable:true}],
  allocations:[{booking_item_id:"item",quantity:4,allocated_rental_revenue_cents:1000,list_price_cents:1000}],quantity:4};
 assert.equal(planStandaloneRemoval(original).removedTaxCents,58);
 assert.throws(()=>planStandaloneRemoval({...original,allocations:[{...original.allocations[0],allocated_rental_revenue_cents:900}]}));
 assert.throws(()=>planStandaloneRemoval({...original,direct:[]}));
});

test("taxable partial removal uses canonical tax response and rejects provider failure",async()=>{
 const {recalculateRemainingTax}=await import("./packageRemovalPreview.ts");
 const settings={taxEnabled:true,calculationMethod:"automatic" as const,displayMode:"exclusive" as const,
  manualTaxRateBasisPoints:0,defaultInvoiceItemTaxable:true};
 const input={old:{id:"product",taxable:true,taxCode:"txcd_99999999",taxCents:80},
  grossCents:500,discountCents:150,settings,exempt:false};
 const result=await recalculateRemainingTax({...input,provider:async lines=>({
  calculationId:"taxcalc_fixture",lines:lines.map(l=>({id:l.id,taxCents:29})),metadata:{connectedAccountId:"acct_fixture"}})});
 assert.equal(result.line.amountCents,350);
 assert.equal(result.line.taxCents,29);
 await assert.rejects(()=>recalculateRemainingTax({...input,provider:async()=>{throw Error("Stripe unavailable");}}));
 await assert.rejects(()=>recalculateRemainingTax({...input,old:{...input.old,taxCents:1},provider:async lines=>({
  calculationId:"taxcalc_fixture",lines:lines.map(l=>({id:l.id,taxCents:29}))})}));
});
