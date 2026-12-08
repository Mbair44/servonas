import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {sendExpoIncomingMessagePush} from "../lib/mobilePush/expoPush.ts";
const valid="ExponentPushToken[unit-test-token]",input={token:valid,businessId:"00000000-0000-0000-0000-000000000001",messageId:"00000000-0000-0000-0000-000000000002",conversationKey:"customer:00000000-0000-0000-0000-000000000003",title:"Acme"};
test("Expo adapter is mockable and classifies provider outcomes without live calls",async()=>{
 const ok=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({data:{status:"ok",id:"ticket-single"}}),{status:200}));assert.deepEqual(ok,{kind:"accepted",ticketId:"ticket-single"});
 const batch=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({data:[{status:"ok",id:"ticket-batch"}]}),{status:200}));assert.deepEqual(batch,{kind:"accepted",ticketId:"ticket-batch"});
 const missingId=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({data:{status:"ok"}}),{status:200}));assert.deepEqual(missingId,{kind:"uncertain",reason:"invalid_ticket_identifier"});
 const invalid=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({data:{status:"error",details:{error:"DeviceNotRegistered"}}}),{status:200}));assert.deepEqual(invalid,{kind:"invalid_token",reason:"DeviceNotRegistered"});
 const credentials=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({data:{status:"error",details:{error:"InvalidCredentials"}}}),{status:200}));assert.equal(credentials.kind,"rejected");
 const extraTickets=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({data:[{status:"ok",id:"one"},{status:"ok",id:"two"}]}),{status:200}));assert.deepEqual(extraTickets,{kind:"uncertain",reason:"malformed_expo_response"});
 const nullTicket=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({data:[null]}),{status:200}));assert.deepEqual(nullTicket,{kind:"uncertain",reason:"malformed_expo_response"});
 const primitiveTicket=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({data:["not-a-ticket"]}),{status:200}));assert.deepEqual(primitiveTicket,{kind:"uncertain",reason:"malformed_expo_response"});
 const retryableTopLevel=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({errors:[{code:"TOO_MANY_NOTIFICATIONS"}]}),{status:200}));assert.deepEqual(retryableTopLevel,{kind:"temporary",reason:"TOO_MANY_NOTIFICATIONS"});
 const retry=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({data:[{status:"error",details:{error:"MessageRateExceeded"}}]}),{status:200}));assert.deepEqual(retry,{kind:"temporary",reason:"MessageRateExceeded"});
 const rejected=await sendExpoIncomingMessagePush(input,async()=>new Response(JSON.stringify({data:[{status:"error",details:{error:"MessageTooBig"}}]}),{status:200}));assert.deepEqual(rejected,{kind:"rejected",reason:"MessageTooBig",details:{status:"error",error:"MessageTooBig"}});
 const unavailable=await sendExpoIncomingMessagePush(input,async()=>new Response("",{status:503}));assert.deepEqual(unavailable,{kind:"uncertain",reason:"http_503"});
 const uncertain=await sendExpoIncomingMessagePush(input,async()=>{throw new Error("timeout");});assert.deepEqual(uncertain,{kind:"uncertain",reason:"request_failed"});
 assert.deepEqual(await sendExpoIncomingMessagePush({...input,token:"bad"},async()=>{throw new Error("must not run");}),{kind:"invalid_token",reason:"invalid_token_format"});
});
test("worker is fail-closed, leased, reauthorized, and bounded",async()=>{
 const [route,migration]=await Promise.all([readFile(new URL("../app/api/cron/mobile-inbound-push/route.ts",import.meta.url),"utf8"),readFile(new URL("../supabase/migrations/20261119000400_mobile_push_notification_foundation.sql",import.meta.url),"utf8")]);
 assert.match(route,/isAuthorizedCronRequest/);assert.match(route,/claim_inbound_message_push_outbox/);assert.match(route,/reconcile_recent_inbound_message_push_intents/);assert.match(route,/begin_inbound_message_push_submission/);assert.match(route,/complete_inbound_message_push_submission/);assert.match(route,/maxRetries=5/);assert.match(route,/authorization_revoked/);assert.match(route,/invalid_token/);assert.match(route,/provider_outcome_uncertain/);assert.match(route,/installation_id/);assert.match(route,/!device\.installation_id/);assert.match(route,/data!==true/);assert.match(route,/last_provider_outcome/);assert.match(route,/result\.kind==="rejected"/);
 assert.match(migration,/for update skip locked/);assert.match(migration,/lease_expires_at<now\(\)/);assert.match(migration,/interval '5 minutes'/);assert.match(migration,/created_at>=now\(\)-interval '10 minutes'/);
});
