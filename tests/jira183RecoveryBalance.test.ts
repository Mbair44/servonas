import test from "node:test";
import assert from "node:assert/strict";
import {recoveryBalance} from "../lib/bookingManage/recoveryBalance";
import {canReplaceScheduledCard} from "../lib/bookingManage/scheduledCardConsent";

test("current booking balance rejects stale or inconsistent obligations",()=>{
 const b={total_cents:18500,amount_paid_cents:9250,refunded_cents:0,balance_due_cents:9250};
 assert.equal(recoveryBalance(b),9250);
 assert.equal(recoveryBalance({...b,total_cents:20000}),null);
 assert.equal(recoveryBalance({...b,amount_paid_cents:18500,balance_due_cents:0}),0);
 assert.equal(recoveryBalance({...b,refunded_cents:1000,balance_due_cents:10250}),10250);
 assert.equal(recoveryBalance({...b,refunded_cents:10000}),null);
 assert.equal(recoveryBalance({...b,total_cents:NaN}),null);
});
test("scheduled card replacement cannot renew expired or revision-based authorization",()=>{
 const b={status:"completed",updated_at:new Date().toISOString(),final_payment_authorized_at:new Date().toISOString(),
  final_payment_authorization_version:"assisted_rental_v1",balance_charge_scheduled_for:new Date(Date.now()+86400000).toISOString(),balance_due_cents:9250};
 assert.equal(canReplaceScheduledCard(b),true);
 assert.equal(canReplaceScheduledCard({...b,final_payment_authorized_at:null}),false);
 assert.equal(canReplaceScheduledCard({...b,final_payment_authorization_version:"jira136_reauth_v1"}),false);
 assert.equal(canReplaceScheduledCard({...b,balance_charge_scheduled_for:new Date(0).toISOString()}),false);
 assert.equal(canReplaceScheduledCard({...b,balance_due_cents:0}),false);
});
