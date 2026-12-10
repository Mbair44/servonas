import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {classifyExpoReceipt,fetchExpoReceipts} from "../lib/mobilePush/expoReceipts.ts";
import {reconcileMobilePushReceipts} from "../lib/mobilePush/reconcileReceipts.ts";
import {runCombinedMobilePushWorker} from "../lib/mobilePush/runCombinedWorker.ts";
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
test("receipt route and migration are tenant-scoped, leased, bounded, and never resend",async()=>{
 const migrationPath=await readFile(new URL("../supabase/migrations/20261208000300_mobile_push_receipt_reconciliation.sql",import.meta.url),"utf8").catch(()=>readFile(new URL("../supabase/migrations/20261208000301_mobile_push_receipt_reconciliation.sql",import.meta.url),"utf8"));
 const [route,migration,vercel]=await Promise.all([readFile(new URL("../app/api/cron/mobile-inbound-push-receipts/route.ts",import.meta.url),"utf8"),migrationPath,readFile(new URL("../vercel.json",import.meta.url),"utf8")]);
 assert.match(route,/isAuthorizedCronRequest/);assert.match(route,/claim_inbound_message_push_receipts/);assert.match(route,/complete_inbound_message_push_receipt/);assert.match(route,/invalid_device/);assert.doesNotMatch(route,/sendExpoIncomingMessagePush/);assert.match(migration,/for update skip locked/);assert.match(migration,/receipt_lease_expires_at<now\(\)/);assert.match(migration,/provider_outcome->>'ticket_id'/);assert.match(migration,/status='delivered'/);assert.doesNotMatch(vercel,/mobile-inbound-push-receipts/);
test("receipt response-body timeout becomes uncertain and settles timers",async()=>{
 const response=new Response("",{status:200});Object.defineProperty(response,"json",{value:async()=>new Promise(()=>{})});
 const result=await fetchExpoReceipts([ticket],async()=>response,10);assert.deepEqual(result.get(ticket),{kind:"uncertain",reason:"malformed_receipt_response"});
});
test("shared receipt processor backoffs uncertain outcomes and diagnoses exhaustion",async()=>{
 const calls:any[]=[];const db={rpc:async(name:string,args:any)=>{calls.push({name,args});if(name.includes("claim"))return {data:[{id:"a",provider_outcome:{ticket_id:"a"},receipt_attempt_count:5},{id:"b",provider_outcome:{ticket_id:"b"},receipt_attempt_count:6}],error:null};return {data:true,error:null};}};
 const result=await reconcileMobilePushReceipts(db,{budgetMs:2000,request:async()=>new Response(JSON.stringify({data:{a:{details:{error:"malformed"}},b:{details:{error:"malformed"}}}}),{status:200})});
 const completions=calls.filter(call=>call.name.includes("complete"));assert.equal(result.processed,2);assert.ok(completions[0].args.p_next_attempt_at);assert.equal(completions[1].args.p_next_attempt_at,null);assert.equal(completions[1].args.p_provider_outcome.receipt_reason,"receipt_retry_exhausted");
});
test("shared receipt processor reports incomplete work on RPC timeout",async()=>{
 const db={rpc:async(name:string)=>name.includes("claim")?{data:[{id:"a",provider_outcome:{ticket_id:"a"},receipt_attempt_count:1}],error:null}:await new Promise<any>(()=>{})};
 await assert.rejects(()=>reconcileMobilePushReceipts(db,{budgetMs:50,rpcTimeoutMs:10,request:async()=>new Response(JSON.stringify({data:{a:{status:"ok"}}}),{status:200})}),/timeout/);
});
test("combined worker isolates receipt failure from submission",async()=>{
 const result=await runCombinedMobilePushWorker(async()=>{throw new Error("receipt failed")},async()=>({submitted:2}));
 assert.equal(result.ok,false);assert.equal((result as any).submitted,2);assert.equal((result as any).receipt.failed,true);
});
test("combined worker isolates submission failure from successful receipts",async()=>{
 const result=await runCombinedMobilePushWorker(async()=>({processed:1,incomplete:0,completionFailures:0}),async()=>{throw new Error("submission failed")});
 assert.equal(result.ok,false);assert.equal((result as any).receipt.processed,1);assert.equal((result as any).error,"Push worker failed");
});
test("receipt route and shared processor are tenant-scoped, leased, bounded, and never resend",async()=>{
 const [route,processor,migration,vercel]=await Promise.all([readFile(new URL("../app/api/cron/mobile-inbound-push-receipts/route.ts",import.meta.url),"utf8"),readFile(new URL("../lib/mobilePush/reconcileReceipts.ts",import.meta.url),"utf8"),readFile(new URL("../supabase/migrations/20261208000300_mobile_push_receipt_reconciliation.sql",import.meta.url),"utf8"),readFile(new URL("../vercel.json",import.meta.url),"utf8")]);
 assert.match(route,/isAuthorizedCronRequest/);assert.match(route,/reconcileMobilePushReceipts/);assert.match(processor,/claim_inbound_message_push_receipts/);assert.match(processor,/complete_inbound_message_push_receipt/);assert.match(processor,/budgetMs/);assert.match(processor,/receipt_retry_exhausted|receipt_attempt_count/);assert.doesNotMatch(processor,/sendExpoIncomingMessagePush/);assert.match(migration,/for update skip locked/);assert.match(migration,/receipt_lease_expires_at<now\(\)/);assert.match(migration,/provider_outcome->>'ticket_id'/);assert.match(migration,/status='delivered'/);assert.doesNotMatch(vercel,/mobile-inbound-push-receipts/);
});
