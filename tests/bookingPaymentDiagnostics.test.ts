import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import {paymentDiagnostic,diagnosticMemberAllowed,diagnosticRecoveryAdvice} from "../lib/bookingManage/paymentDiagnostics";
const session={id:"cs",mode:"payment",status:"open",payment_status:"unpaid",expires_at:100,
 amount_total:7933,currency:"usd",payment_intent:null,url:"https://checkout.stripe.com/example",
 metadata:{business_id:"business",booking_id:"booking",payment_kind:"customer_balance"}} as unknown as Stripe.Checkout.Session;
const scope={sessionId:"cs",businessId:"business",bookingId:"booking",amount:7933,now:1000};
test("only a matching open unpaid session exposes its URL",()=>{
 assert.equal(paymentDiagnostic(session,scope).checkoutUrl,session.url);
 for(const change of [{status:"expired"},{payment_status:"paid"},{expires_at:1},{amount_total:1},
  {currency:"eur"},{payment_intent:{status:"processing"}},{metadata:{...session.metadata,business_id:"other"}}])
  assert.equal(paymentDiagnostic({...session,...change} as Stripe.Checkout.Session,scope).checkoutUrl,null);
});

test("only tenant owner and admin roles may inspect",()=>{
 for(const role of ["owner","admin"])assert.equal(diagnosticMemberAllowed(role),true);
 for(const role of ["employee","manager",null,undefined,"platform_admin"])assert.equal(diagnosticMemberAllowed(role),false);
});
test("uncertain and paid states direct operators to review",()=>{
 assert.match(diagnosticRecoveryAdvice("complete","paid"),/reconciliation/);
 assert.match(diagnosticRecoveryAdvice("expired","unpaid"),/owner/);
});
import {readFileSync} from "node:fs";
test("endpoint scopes lookups and permits only audit writes and Stripe retrieval",()=>{
 const route=readFileSync("app/api/admin/booking-payment-diagnostics/route.ts","utf8");
 assert.match(route,/diagnosticMemberAllowed\(membership\?\.role\)/);
 assert.match(route,/\.eq\("business_id",business\)\.eq\("id",bookingId\)/);
 assert.match(route,/\.eq\("booking_id",bookingId\)\.eq\("status","active"\)/);
 assert.match(route,/stripeAccount:a\.provider_account_id/);
 assert.match(route,/private, no-store/);
 assert.match(route,/if\(auditError\)return reply/);
 assert.equal((route.match(/\.insert\(/g)??[]).length,1);
 assert.doesNotMatch(route,/\.update\(|\.delete\(|\.create\(|\.expire\(/);
 assert.doesNotMatch(route,/body\.(sessionId|accountId)/);
});
