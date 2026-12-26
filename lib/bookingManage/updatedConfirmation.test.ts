import test from "node:test";
import assert from "node:assert/strict";
import {updatedConfirmationContent,updatedConfirmationEligible} from "./updatedConfirmation";
const snapshot={customerId:"c",bookingNumber:182,totalCents:10018,taxCents:768,discountCents:3964,paidCents:2085,balanceCents:7933,
 items:[{name:"Table",quantity:3}]};
const event={state:"claimed",business_id:"b",booking_id:"k",revision_id:"r",snapshot};
const booking={id:"k",business_id:"b",customer_id:"c",status:"confirmed",total_cents:10018,tax_cents:768,
 discount_cents:3964,amount_paid_cents:2085,balance_due_cents:7933};
const customer={id:"c",business_id:"b",is_active:true,preferred_contact_method:"email",email:"synthetic@example.invalid"};
test("confirmation uses committed snapshot and suppresses stale or unauthorized delivery",()=>{
 const input={event,booking,customer,latestRevisionId:"r"};
 assert.equal(updatedConfirmationEligible(input),true);
 assert.equal(updatedConfirmationEligible({...input,latestRevisionId:"new"}),false);
 assert.equal(updatedConfirmationEligible({...input,booking:{...booking,customer_id:"other"}}),false);
 assert.equal(updatedConfirmationEligible({...input,customer:{...customer,marketing_email_status:"unsubscribed"}}),false);
 assert.equal(updatedConfirmationEligible({...input,booking:{...booking,balance_due_cents:0}}),false);
 assert.equal(updatedConfirmationEligible({...input,event:{...event,state:"sent"}}),false);
 const message=updatedConfirmationContent(snapshot,"https://example.invalid/manage-booking/synthetic");
 assert.match(message.text,/\$79\.33/);assert.match(message.text,/3 × Table/);
 assert.throws(()=>updatedConfirmationContent(snapshot,"http://example.invalid"));
});
