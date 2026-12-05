import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

test("immediate dispatch is asynchronous after durable enqueue and shares the fallback worker",async()=>{
 const [webhook,dispatcher,cron]=await Promise.all([
  readFile(new URL("../app/api/twilio/inbound/route.ts",import.meta.url),"utf8"),
  readFile(new URL("../lib/mobilePush/dispatcher.ts",import.meta.url),"utf8"),
  readFile(new URL("../app/api/cron/mobile-inbound-push/route.ts",import.meta.url),"utf8"),
 ]);
 assert.match(webhook,/enqueue_inbound_message_push_intents/);
 assert.match(webhook,/isCronJobEnabled\("mobile-inbound-push"\)/);
 assert.match(webhook,/after\(async\(\)=>\{try\{await dispatchInboundMessagePushes\(db\)/);
 assert.match(dispatcher,/export async function dispatchInboundMessagePushes/);
 assert.match(cron,/dispatchInboundMessagePushes\(db\)/);
 assert.match(cron,/isAuthorizedCronRequest\(request,"mobile-inbound-push"\)/);
});

test("dispatcher preserves the no-duplicate submission boundary and quarantine",async()=>{
 const sql=await readFile(new URL("../supabase/migrations/20261201000100_mobile_push_delivery_idempotency.sql",import.meta.url),"utf8");
 const dispatcher=await readFile(new URL("../lib/mobilePush/dispatcher.ts",import.meta.url),"utf8");
 assert.match(dispatcher,/begin_inbound_message_push_submission/);
 assert.match(dispatcher,/complete_inbound_message_push_submission/);
 assert.match(sql,/submission_started_at is null/);
 assert.match(sql,/status='uncertain'/);
 assert.match(sql,/for update skip locked/);
});
