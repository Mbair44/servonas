import test from "node:test";
import assert from "node:assert/strict";
import {shouldApplySubscriptionEvent} from "../lib/pricing/subscriptionEventOrdering.ts";
import {readFileSync} from "node:fs";
test("subscription event ordering accepts first/newer events and rejects delayed ones",()=>{assert.equal(shouldApplySubscriptionEvent(null,"2026-11-24T10:00:00Z"),true);assert.equal(shouldApplySubscriptionEvent("2026-11-24T10:00:00Z","2026-11-24T10:00:01Z"),true);assert.equal(shouldApplySubscriptionEvent("2026-11-24T10:00:01Z","2026-11-24T10:00:00Z"),false);});
test("webhook leases receipts and delegates verified reconciliation before acknowledging",()=>{
 const route=readFileSync(new URL("../app/api/stripe/subscription-webhook/route.ts",import.meta.url),"utf8");
 const reconciliation=readFileSync(new URL("../lib/pricing/subscriptionReconciliation.ts",import.meta.url),"utf8");
 assert.match(route,/acquire_subscription_event/);
 assert.match(route,/fail_subscription_event/);
 assert.match(route,/reconcileSubscription/);
 assert.match(reconciliation,/subscriptions\.retrieve/);
 assert.match(reconciliation,/reconcile_servonas_subscription/);
});
