import assert from "node:assert/strict";
import {test} from "node:test";
import {checkoutAttemptId} from "../lib/checkoutObservability.ts";

test("checkout attempt IDs accept UUIDs and never accept arbitrary log input",()=>{
  const id="11111111-1111-4111-8111-111111111111";
  assert.equal(checkoutAttemptId(id),id);
  assert.match(checkoutAttemptId(null),/^[0-9a-f-]{36}$/i);
  assert.match(checkoutAttemptId("customer@example.com"),/^[0-9a-f-]{36}$/i);
});

test("checkout status route is read-only and exposes no customer or token fields",async()=>{
  const route=await (await import("node:fs/promises")).readFile(new URL("../app/api/public-booking/[businessSlug]/mixed-cart/status/route.ts",import.meta.url),"utf8");
  assert.match(route,/select\("status,session_id,booking_id,submitted_at"\)/);
  assert.doesNotMatch(route,/email|phone|identity|token|quote/);
  assert.match(route,/Cache-Control/);
});
