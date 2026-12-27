import test from "node:test";
import assert from "node:assert/strict";
import {amendmentReviewReasons} from "./amendmentReview";
const base={jobStatus:"scheduled",operations:[],invoices:[],returnReceipts:[],returnHold:false,refundIntents:[],complete:true};
test("advanced amendment review preserves issued invoices and physical custody",()=>{
 assert.deepEqual(amendmentReviewReasons(base),[]);
 assert.match(amendmentReviewReasons({...base,invoices:[{status:"sent",currency:"USD",amount_paid_cents:0,amount_refunded_cents:0}]})[0],/invoice/);
 assert.match(amendmentReviewReasons({...base,returnReceipts:[{outcome:"exception"}]})[0],/custody/);
 assert.match(amendmentReviewReasons({...base,operations:[{status:"dispatched"}]})[0],/custody/);
 assert.match(amendmentReviewReasons({...base,refundIntents:[{status:"unknown"}]})[0],/refund/);
 assert.match(amendmentReviewReasons({...base,complete:false})[0],/unavailable/);
});
