import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import {isVerifiedUnpaidBalanceCheckout} from "../lib/bookingManage/expireBalanceCheckout";

const identity={sessionId:"cs_test_123",bookingId:"booking-1",businessId:"business-1",amountCents:7955};
const session=(overrides:Record<string,unknown>={})=>({
 id:identity.sessionId,metadata:{booking_id:identity.bookingId,business_id:identity.businessId,payment_kind:"customer_balance"},
 mode:"payment",currency:"usd",amount_total:7955,payment_status:"unpaid",status:"open",payment_intent:null,
 ...overrides,
}) as unknown as Stripe.Checkout.Session;

test("only the exact unpaid balance checkout can be expired",()=>{
 assert.equal(isVerifiedUnpaidBalanceCheckout(session(),identity),true);
 assert.equal(isVerifiedUnpaidBalanceCheckout(session({payment_status:"paid"}),identity),false);
 assert.equal(isVerifiedUnpaidBalanceCheckout(session({amount_total:7000}),identity),false);
 assert.equal(isVerifiedUnpaidBalanceCheckout(session({metadata:{booking_id:"other",business_id:identity.businessId,payment_kind:"customer_balance"}}),identity),false);
 assert.equal(isVerifiedUnpaidBalanceCheckout(session({status:"complete"}),identity),false);
});

test("the claim closes only after Stripe confirms an expired unpaid session",()=>{
 assert.equal(isVerifiedUnpaidBalanceCheckout(session(),identity,true),false);
 assert.equal(isVerifiedUnpaidBalanceCheckout(session({status:"expired"}),identity,true),true);
 assert.equal(isVerifiedUnpaidBalanceCheckout(session({status:"expired",payment_intent:{status:"succeeded"}}),identity,true),false);
 assert.equal(isVerifiedUnpaidBalanceCheckout(session({status:"expired",payment_intent:{status:"canceled"}}),identity,true),true);
});
