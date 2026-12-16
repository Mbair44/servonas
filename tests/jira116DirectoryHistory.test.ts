import {test} from "node:test";
import assert from "node:assert/strict";
import {collectInvoiceDirectory,invoiceMatchesSearch} from "../lib/financial/invoiceDirectory";
import {canReviewRefunds} from "../lib/financial/refundReview";
import {refundActivity} from "../lib/financial/refundActivity";

test("search covers all tenant pages, including rows beyond the API limit",async()=>{
 const rows=Array.from({length:1200},(_,i)=>({id:String(i+1).padStart(5,"0"),
  invoice_number:"INV-"+(i+1),title:"Rental",customerName:"Customer"}));
 const cursors:Array<string|null>=[];
 const result=await collectInvoiceDirectory(async after=>{
  cursors.push(after);
  // Simulate a server cap smaller than the requested batch.
  return {data:rows.filter(r=>after===null||r.id>after).slice(0,137),error:null};
 });
 assert.equal(result.data.length,1200);
 assert.equal(cursors.length,10);
 assert.deepEqual(result.data.filter(r=>invoiceMatchesSearch(r,"INV-1046")).map(r=>r.invoice_number),["INV-1046"]);
 assert.equal(invoiceMatchesSearch(rows[1045],"inv 1046"),true);
 assert.equal(invoiceMatchesSearch(rows[1045],"-"),false);
});
test("directory errors and repeated cursors never return a partial dataset",async()=>{
 const result=await collectInvoiceDirectory(async after=>after?{data:null,error:{message:"unavailable"}}:{data:[{id:"a"}],error:null});
 assert.equal(result.data.length,0);assert.ok(result.error);
 const repeat=await collectInvoiceDirectory(async()=>({data:[{id:"a"}],error:null}));
 assert.equal(repeat.data.length,0);assert.ok(repeat.error);
});
test("historical refunds appear without invented review events",()=>{
 const records=[{id:"historical",amount_cents:22500,status:"succeeded",reason:"Recorded refund",
  requested_at:"2026-11-29T18:51:18Z",completed_at:"2026-11-29T18:51:18Z"}];
 const activity=refundActivity(records,[]);
 assert.equal(activity.length,1);assert.equal(activity[0].kind,"refund");assert.equal(activity[0].amount,22500);
 const combined=refundActivity(records,[{id:"event",request_id:"request",event:"approved",actor_id:"owner",created_at:"2026-12-01T00:00:00Z"}]);
 assert.equal(combined.length,2);assert.equal(combined[0].kind,"review");assert.equal(combined[0].actor,"owner");
 assert.deepEqual(refundActivity([],[]),[]);
});

test("refund review access requires tenant owner or admin",()=>{
 assert.equal(canReviewRefunds("owner",false),true);
 assert.equal(canReviewRefunds("admin",false),true);
 for(const role of ["staff","manager","platform_admin",null])assert.equal(canReviewRefunds(role,false),false);
 assert.equal(canReviewRefunds("admin",true),false);
});
