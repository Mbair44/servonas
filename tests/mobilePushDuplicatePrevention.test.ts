import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {sendExpoIncomingMessagePush} from "../lib/mobilePush/expoPush.ts";

const migration=()=>readFile(new URL("../supabase/migrations/20261201000100_mobile_push_delivery_idempotency.sql",import.meta.url),"utf8");
const deliveryGuard=()=>readFile(new URL("../supabase/migrations/20261204000100_mobile_push_installation_delivery_guard.sql",import.meta.url),"utf8");

test("push delivery migration makes Twilio replay and duplicate registration safe",async()=>{
 const sql=await migration();
 // The existing outbox key is the webhook idempotency boundary; the new active
 // installation key replaces an old token without affecting other installations.
 const foundation=await readFile(new URL("../supabase/migrations/20261119000400_mobile_push_notification_foundation.sql",import.meta.url),"utf8");
 assert.match(foundation,/unique\(business_id,message_id,device_registration_id\)/);
 assert.match(sql,/mobile_device_registrations_installation_unique/);
 assert.match(sql,/where installation_id is not null and is_active/);
 assert.match(sql,/installation_id=v_installation_id and expo_push_token<>p_expo_push_token and is_active/);
 assert.match(sql,/business_id=p_business_id and user_id=auth\.uid\(\)/);
});

test("legacy unidentified registrations cannot fan one event out to stale tokens",async()=>{
 const sql=await deliveryGuard();
 assert.match(sql,/d\.is_active and d\.installation_id is not null/);
 assert.match(sql,/join public\.mobile_device_registrations d on d\.business_id=r\.business_id and d\.is_active and d\.installation_id is not null/);
 assert.match(sql,/on conflict\(business_id,message_id,device_registration_id\) do nothing/);
 assert.match(sql,/drop function if exists public\.register_mobile_device\(uuid,text\)/);
 assert.doesNotMatch(sql,/delete from public\.mobile_device_registrations/i);
});

test("exclusive submission state prevents concurrent workers and repeat runs from resending",async()=>{
 const sql=await migration();
 assert.match(sql,/begin_inbound_message_push_submission/);
 assert.match(sql,/submission_started_at is null/);
 assert.match(sql,/lease_owner=p_lease_owner and submission_token=p_submission_token/);
 assert.match(sql,/quarantine_expired_inbound_message_push_submissions/);
 assert.match(sql,/status='uncertain'/);
 assert.match(sql,/interval '10 minutes'/);
 // A completed outbox row is absent from the claim predicate, while a known
 // rate-limit outcome remains retryable and gets a fresh submission token.
 assert.match(sql,/status in \('pending','retryable_failure'\)/);
 assert.match(sql,/submission_started_at=null,submission_token=null/);
});

test("mocked Expo outcomes retry known failures but quarantine ambiguous delivery",async()=>{
 const input={token:"ExponentPushToken[unit-test-token]",businessId:"00000000-0000-0000-0000-000000000001",messageId:"00000000-0000-0000-0000-000000000002",conversationKey:null,title:"Acme"};
 assert.equal((await sendExpoIncomingMessagePush(input,async()=>new Response("",{status:429}))).kind,"temporary");
 assert.equal((await sendExpoIncomingMessagePush(input,async()=>new Response("",{status:503}))).kind,"uncertain");
 assert.equal((await sendExpoIncomingMessagePush(input,async()=>{throw new Error("connection reset")})).kind,"uncertain");
});

test("worker retains tenant-scoped eligibility and multi-device intent fanout",async()=>{
 const [foundation,worker,dispatcher]=await Promise.all([readFile(new URL("../supabase/migrations/20261119000400_mobile_push_notification_foundation.sql",import.meta.url),"utf8"),readFile(new URL("../app/api/cron/mobile-inbound-push/route.ts",import.meta.url),"utf8"),readFile(new URL("../lib/mobilePush/dispatcher.ts",import.meta.url),"utf8")]);
 assert.match(foundation,/where d\.business_id=p_business_id and d\.is_active/);
 assert.match(foundation,/join public\.employee_mobile_notification_preferences p on p\.business_id=e\.business_id/);
 assert.match(foundation,/on conflict\(business_id,message_id,device_registration_id\) do nothing/);
 assert.match(worker,/dispatchInboundMessagePushes/);
 assert.match(dispatcher,/begin_inbound_message_push_submission/);
 assert.match(dispatcher,/complete_inbound_message_push_submission/);
 assert.match(dispatcher,/quarantine_expired_inbound_message_push_submissions/);
 assert.match(dispatcher,/expo_push_token,installation_id,is_active/);
 assert.match(dispatcher,/!device\.installation_id/);
});

test("the scheduled worker cannot be the prompt-delivery path",async()=>{
 const vercel=await readFile(new URL("../vercel.json",import.meta.url),"utf8");
 const foundation=await readFile(new URL("../supabase/migrations/20261119000400_mobile_push_notification_foundation.sql",import.meta.url),"utf8");
 // This is an operational regression: a five-minute cron interval is the
 // observed latency floor for inbound push delivery when the webhook only
 // persists the durable outbox intent.
 assert.match(vercel,/mobile-inbound-push/);
 assert.match(vercel,/\*\/5 \* \* \* \*/);
 assert.match(foundation,/created_at/);
 assert.match(foundation,/delivered_at/);
});
