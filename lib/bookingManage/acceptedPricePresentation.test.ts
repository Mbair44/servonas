import test from "node:test";
import assert from "node:assert/strict";
import {acceptedPricePresentation} from "./acceptedPricePresentation.ts";

const snapshot={settings:{displayMode:"exclusive"},lines:[
 {id:"package:p:a",amountCents:700,discountCents:300,taxCents:58},
 {id:"x",amountCents:140,discountCents:60,taxCents:12},
 {id:"delivery",amountCents:100,discountCents:0,taxCents:0}
]};
const amounts={subtotal:1200,discount:360,delivery:100,tax:70,total:1010};
const items=[{id:"p",name:"Package",quantity:4,package:true},{id:"x",name:"Chair",quantity:3}];
test("accepted line prices and rounding reconcile to the booking",()=>{
 const result=acceptedPricePresentation(snapshot,amounts,items)!;
 assert.equal(result.totalSavings,360);
 assert.deepEqual(result.lines.map(l=>[l.originalUnit,l.discountedUnit,l.net]),[[250,175,700],[null,null,140]]);
});
test("missing, stale, duplicate or incomplete evidence is never presented as accepted pricing",()=>{
 assert.equal(acceptedPricePresentation(null,amounts,items),null);
 assert.equal(acceptedPricePresentation(snapshot,{...amounts,total:1011},items),null);
 assert.equal(acceptedPricePresentation(snapshot,amounts,[...items,items[0]]),null);
 assert.equal(acceptedPricePresentation({...snapshot,lines:snapshot.lines.slice(1)},amounts,items),null);
 assert.equal(acceptedPricePresentation({...snapshot,lines:[...snapshot.lines,snapshot.lines[0]]},amounts,items),null);
});
test("inclusive tax is not added twice",()=>{
 assert.ok(acceptedPricePresentation({...snapshot,settings:{displayMode:"inclusive"}},{...amounts,total:940},items));
});
