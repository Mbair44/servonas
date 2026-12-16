import assert from "node:assert/strict";
import {test} from "node:test";
import {checkoutCartPreview} from "../lib/checkoutCartPreview";

test("known cart prices include quantities and validated discounts without inventing totals",()=>{
 const preview=checkoutCartPreview("cart",[
  {id:"rental:1",name:"Table",quantity:2,amountCents:2000},
  {id:"package:1",name:"Party package",quantity:1,amountCents:10000},
  {id:"addon:1",name:"Cover",quantity:3,amountCents:1500}
 ],1000,"SAVE");
 assert.equal(preview.knownSubtotalCents,13500);
 assert.equal(preview.complete,true);
 assert.equal(preview.discountCents,1000);
 assert.equal("totalCents" in preview,false);
});

test("unknown seasonal prices are never treated as zero or as a complete subtotal",()=>{
 const preview=checkoutCartPreview("seasonal",[
  {id:"rental:1",name:"Bounce house",quantity:1,amountCents:null},
  {id:"addon:1",name:"Cover",quantity:1,amountCents:0}
 ]);
 assert.equal(preview.knownSubtotalCents,0);
 assert.equal(preview.complete,false);
 assert.equal(checkoutCartPreview("unknown",[{id:"p",name:"Package",quantity:1,amountCents:null}]).knownSubtotalCents,null);
});
