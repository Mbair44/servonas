import test from "node:test";
import assert from "node:assert/strict";
import {authorizationEnabled,authorizationCurrent,authorizationAcceptedCurrent} from "./paymentAuthorizationPolicy";

const now=Date.parse("2026-12-23T12:00:00Z");
const revision="2026-12-23T10:00:00Z",charge="2026-12-26T07:00:00Z";
const booking={updated_at:revision,customer_id:"customer",total_cents:10776,amount_paid_cents:2085,
 balance_due_cents:8691,status:"confirmed",payment_reconciliation_status:"clear",stripe_customer_id:"cus_test"};
const request={status:"requested",booking_revision:revision,customer_id:"customer",total_cents:10776,
 paid_cents:2085,amount_cents:8691,currency:"USD",terms_version:"jira136_v1",stripe_customer_id:"cus_test",
 expires_at:"2026-12-25T07:00:00Z",charge_at:charge};

test("feature gate requires an explicitly enabled matching tenant",()=>{
 assert.equal(authorizationEnabled("a",{}),false);
 assert.equal(authorizationEnabled("a",{JIRA136_REAUTH_ENABLED:"true",JIRA136_REAUTH_BUSINESS_ID:"b"}),false);
 assert.equal(authorizationEnabled("a",{JIRA136_REAUTH_ENABLED:"true",JIRA136_REAUTH_BUSINESS_ID:"a"}),true);
});
test("request expires and rejects changes to the financial snapshot",()=>{
 assert.equal(authorizationCurrent(request,booking,now),true);
 for(const patch of [{updated_at:charge},{customer_id:"other"},{total_cents:10777},{amount_paid_cents:2086},
  {balance_due_cents:8690},{stripe_customer_id:"other"},{status:"canceled"},{payment_reconciliation_status:"reconciliation_required"}])
  assert.equal(authorizationCurrent(request,{...booking,...patch},now),false);
 for(const patch of [{status:"revoked"},{expires_at:revision},{charge_at:revision},{currency:"EUR"},{terms_version:"other"}])
  assert.equal(authorizationCurrent({...request,...patch},booking,now),false);
});
test("accepted link is read-only and cannot authorize a changed balance or card",()=>{
 const a={...request,status:"authorized",stripe_payment_method_id:"pm_test"};
 const b={...booking,stripe_payment_method_id:"pm_test",final_payment_authorized_at:revision,
  final_payment_authorization_version:"jira136_reauth_v1",balance_charge_scheduled_for:charge};
 assert.equal(authorizationAcceptedCurrent(a,b),true);
 assert.equal(authorizationCurrent(a,b,now),false);
 assert.equal(authorizationAcceptedCurrent(a,{...b,balance_due_cents:9000}),false);
 assert.equal(authorizationAcceptedCurrent(a,{...b,stripe_payment_method_id:"other"}),false);
});
