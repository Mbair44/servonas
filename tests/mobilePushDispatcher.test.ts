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
 assert.match(webhook,/after\(async\(\)=>\{const startedAt=Date\.now\(\);/);
 assert.match(webhook,/dispatchInboundMessagePushes\(db\)/);
 assert.match(dispatcher,/export async function dispatchInboundMessagePushes/);
 assert.match(cron,/dispatchInboundMessagePushes\(db\)/);
});

test("immediate and cron paths keep customer content out of push payloads",async()=>{
 const [webhook,dispatcher,sender,telemetry]=await Promise.all([
  readFile(new URL("../app/api/twilio/inbound/route.ts",import.meta.url),"utf8"),
  readFile(new URL("../lib/mobilePush/dispatcher.ts",import.meta.url),"utf8"),
  readFile(new URL("../lib/mobilePush/expoPush.ts",import.meta.url),"utf8"),
  readFile(new URL("../lib/mobilePush/telemetry.ts",import.meta.url),"utf8"),
 ]);
 assert.match(webhook,/fast_path_registered/);
 assert.match(webhook,/fast_path_started/);
 assert.doesNotMatch(dispatcher,/buildIncomingMessagePreview|counterparty_phone_e164/);
 assert.match(dispatcher,/device_changed/);
 assert.match(dispatcher,/recipientUserId:device.user_id/);
 assert.match(dispatcher,/worker_completed/);
 assert.match(sender,/New activity. Open Servonas to view/);
 assert.doesNotMatch(telemetry,/body|phone|token|preview/);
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
