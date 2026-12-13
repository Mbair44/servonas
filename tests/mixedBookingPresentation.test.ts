import assert from "node:assert/strict";
import {test} from "node:test";
import {
 assertLegacyBookingChange,mixedBookingBalance,mixedBookingMayConfirm,mixedBookingStatus,
 rentalLineDescription,resolveMixedBookingPresentation,
} from "../lib/rentalBookingPresentation.ts";
import {renderPaymentReceipt} from "../lib/communications/paymentReceipt.ts";

const seating={id:"seating",name:"Seating for 24",quantity:1,unitPriceCents:9000,
 components:[{inventoryItemId:"table",name:"Folding table",quantity:4},{inventoryItemId:"chair",name:"Folding chair",quantity:24}]};
const direct=[{inventoryItemId:"bounce",name:"Castle Bounce House",quantity:1,unitPriceCents:19500},
 {inventoryItemId:"table",name:"Additional folding tables",quantity:2,unitPriceCents:1000}];
const snapshot={bundle_snapshot:{version:2,packages:[seating]},selection_snapshot:{direct},rental_subtotal_cents:30500};

test("customer lines charge a package once and use booking-time names and unit prices",()=>{
 const result=resolveMixedBookingPresentation(snapshot)!;
 assert.equal(result.subtotalCents,30500);
 assert.deepEqual(result.lines.map(line=>[line.name,line.totalCents]),[
  ["Castle Bounce House",19500],["Additional folding tables",2000],["Seating for 24",9000],
 ]);
 assert.equal(rentalLineDescription(result.lines[2]),"Includes 4 × Folding table, 24 × Folding chair per package");
 assert.equal(resolveMixedBookingPresentation({bundle_snapshot:{version:1}}),null);
 assert.equal(resolveMixedBookingPresentation(null),null);
});

test("multiple packages and quantities preserve per-package contents and distinct totals",()=>{
 const result=resolveMixedBookingPresentation({
  bundle_snapshot:{version:2,packages:[{...seating,quantity:2},{...seating,id:"small",name:"Smaller",unitPriceCents:4500}]},
  selection_snapshot:{direct:[]},rental_subtotal_cents:22500,
 })!;
 assert.deepEqual(result.lines.map(line=>[line.quantity,line.totalCents,line.components[0].quantity]),[[2,18000,4],[1,4500,4]]);
 assert.throws(()=>resolveMixedBookingPresentation({...snapshot,rental_subtotal_cents:30501}),/does not reconcile/);
 assert.throws(()=>resolveMixedBookingPresentation({...snapshot,bundle_snapshot:{version:2,packages:[{...seating,components:[]}]}}),/incomplete/);
});

function testDatabase(data:unknown,error:unknown=null){
 const read:string[][]=[];
 const query={
  select(){return query;},
  eq(key:string,id:string){read.push([key,id]);return query;},
  async maybeSingle(){return {data,error};},
 };
 return {read,db:{from(){return query;}} as unknown as Parameters<typeof mixedBookingMayConfirm>[0]};
}

test("unresolved states suppress confirmations and token amendments are checked within the tenant",async()=>{
 const review=testDatabase({status:"paid_review"});
 assert.equal(await mixedBookingMayConfirm(review.db,"tenant","booking","confirmed"),false);
 assert.equal(mixedBookingStatus("confirmed","paid_review"),"Payment under review");
 assert.deepEqual(review.read,[["business_id","tenant"],["booking_id","booking"]]);
 const accepted=testDatabase({status:"finalized"});
 assert.equal(await mixedBookingMayConfirm(accepted.db,"tenant","booking","pending_payment"),false);
 assert.equal(await mixedBookingMayConfirm(accepted.db,"tenant","booking","confirmed"),true);
 await assert.rejects(assertLegacyBookingChange(testDatabase(snapshot).db,"tenant","booking"),/require review/);
 await assert.rejects(assertLegacyBookingChange(testDatabase(null,new Error("database")).db,"tenant","booking"),/could not be verified/);
 await assertLegacyBookingChange(testDatabase(null).db,"tenant","legacy");
});

test("uncollected deposits do not appear as received, and receipt content is escaped",()=>{
 const booking={status:"pending_payment",total_cents:33550,amount_paid_cents:0,balance_due_cents:25162};
 assert.deepEqual(mixedBookingBalance(booking),{received:0,due:33550});
 assert.deepEqual(mixedBookingBalance({...booking,status:"confirmed",amount_paid_cents:8388}),{received:8388,due:25162});
 const receipt=renderPaymentReceipt({businessName:"Rental business",customerName:"Test",invoiceNumber:"1001",
  amountCents:8388,balanceCents:25162,currency:"USD",rentalLines:["Seating <fixture>","Includes 4 tables"]});
 assert.match(receipt.text,/\$83\.88/);
 assert.match(receipt.text,/\$251\.62/);
 assert.match(receipt.html,/Seating &lt;fixture&gt;/);
 assert.match(receipt.html,/Includes 4 tables/);
});
