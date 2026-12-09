import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {classifyExpoReceipt,fetchExpoReceipts} from "../lib/mobilePush/expoReceipts.ts";
const ticket="ticket-1";
test("receipt outcomes distinguish confirmation, permanent failure, credentials, and malformed/missing receipts",()=>{
 assert.deepEqual(classifyExpoReceipt(ticket,{data:{[ticket]:{status:"ok"}}}),{kind:"confirmed"});
 assert.deepEqual(classifyExpoReceipt(ticket,{data:{[ticket]:{status:"error",details:{error:"DeviceNotRegistered"}}}}),{kind:"permanent_failure",reason:"invalid_device"});
 assert.deepEqual(classifyExpoReceipt(ticket,{data:{[ticket]:{status:"error",details:{error:"InvalidCredentials"}}}}),{kind:"permanent_failure",reason:"provider_credentials_invalid"});
 assert.deepEqual(classifyExpoReceipt(ticket,{data:{[ticket]:{details:{error:"DeviceNotRegistered"}}}}),{kind:"uncertain",reason:"malformed_receipt_response"});
 assert.deepEqual(classifyExpoReceipt(ticket,{data:{}}),{kind:"uncertain",reason:"missing_receipt"});
 assert.deepEqual(classifyExpoReceipt(ticket,{data:{[ticket]:null}}),{kind:"uncertain",reason:"missing_receipt"});
 assert.deepEqual(classifyExpoReceipt(ticket,{data:{[ticket]:"bad"}}),{kind:"uncertain",reason:"missing_receipt"});
});
test("receipt polling batches tickets and retries transport/provider throttling",async()=>{
 const calls:RequestInit[]=[];const result=await fetchExpoReceipts(["a","b"],async(_url,init)=>{calls.push(init??{});return new Response(JSON.stringify({data:{a:{status:"ok"},b:{status:"error",details:{error:"MessageRateExceeded"}}}}),{status:200});});
 assert.deepEqual([...result.values()],[{kind:"confirmed"},{kind:"temporary",reason:"MessageRateExceeded"}]);assert.deepEqual(JSON.parse(String(calls[0]?.body)),{ids:["a","b"]});
 const retry=await fetchExpoReceipts([ticket],async()=>new Response("",{status:429}));assert.deepEqual(retry.get(ticket),{kind:"temporary",reason:"http_429"});
});
test("receipt route and shared processor are tenant-scoped, leased, bounded, and never resend",async()=>{
 const [route,processor,migration,vercel]=await Promise.all([readFile(new URL("../app/api/cron/mobile-inbound-push-receipts/route.ts",import.meta.url),"utf8"),readFile(new URL("../lib/mobilePush/reconcileReceipts.ts",import.meta.url),"utf8"),readFile(new URL("../supabase/migrations/20261208000300_mobile_push_receipt_reconciliation.sql",import.meta.url),"utf8"),readFile(new URL("../vercel.json",import.meta.url),"utf8")]);
 assert.match(route,/isAuthorizedCronRequest/);assert.match(route,/reconcileMobilePushReceipts/);assert.match(processor,/claim_inbound_message_push_receipts/);assert.match(processor,/complete_inbound_message_push_receipt/);assert.match(processor,/budgetMs/);assert.match(processor,/receipt_retry_exhausted|receipt_attempt_count/);assert.doesNotMatch(processor,/sendExpoIncomingMessagePush/);assert.match(migration,/for update skip locked/);assert.match(migration,/receipt_lease_expires_at<now\(\)/);assert.match(migration,/provider_outcome->>'ticket_id'/);assert.match(migration,/status='delivered'/);assert.doesNotMatch(vercel,/mobile-inbound-push-receipts/);
});
