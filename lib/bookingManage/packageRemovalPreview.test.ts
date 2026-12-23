import test from "node:test";
import assert from "node:assert/strict";
import {planStandaloneRemoval} from "./packageRemovalPreview.ts";
import {packageWebEditorEnabled} from "./packageAmendmentGate.ts";
const input={
 item:{id:"item",inventory_item_id:"product",quantity:4,unit_price_cents:250},
 direct:[{inventoryItemId:"product",quantity:4,unitPriceCents:250}],
 items:[{inventoryItemId:"product",quantity:4}],
 taxLines:[{id:"amendment:product",amountCents:700,discountCents:300,taxCents:0,taxable:false}],
 sources:[{id:"source",pricing_snapshot:{plan:{lines:[{inventoryItemId:"product",quantity:4,unitPriceCents:250}]},
  deltaTaxLines:[{id:"amendment:product",taxCents:0,taxable:false}]}}],
 quantity:2,
};
test("partial removal preserves historical unit and discount allocation",()=>{
 assert.deepEqual(planStandaloneRemoval(input),{inventoryItemId:"product",bookingItemId:"item",sourceAmendmentId:"source",
  taxLineId:"amendment:product",beforeQuantity:4,quantity:2,unitPriceCents:250,grossCents:500,discountCents:150,netCents:350});
});
test("package quantities, taxable lines and ambiguous sources are protected",()=>{
 assert.throws(()=>planStandaloneRemoval({...input,items:[{inventoryItemId:"product",quantity:8}]}));
 assert.throws(()=>planStandaloneRemoval({...input,taxLines:[{...input.taxLines[0],taxable:true}]}));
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
