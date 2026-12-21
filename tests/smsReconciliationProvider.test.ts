import test from "node:test";
import assert from "node:assert/strict";
import {reconcileSmsReceipt} from "../lib/twilio/messageUsage.ts";

const business="00000000-0000-4000-8000-000000000001",id="00000000-0000-4000-8000-000000000002";
const account="AC"+"1".repeat(32),sid="SM"+"2".repeat(32);
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json"}});

test("reconciliation reads Twilio and retries history without sending or duplicating usage",async()=>{
 const originalFetch=globalThis.fetch;
 const originalUrl=process.env.NEXT_PUBLIC_SUPABASE_URL,originalKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 process.env.NEXT_PUBLIC_SUPABASE_URL="https://sms-test.invalid";process.env.SUPABASE_SERVICE_ROLE_KEY="fixture";
 let usage:Record<string,unknown>|null=null,historyCalls=0,failHistory=true,providerReads=0;
 const receipt={id,business_id:business,account_sid:account,message_sid:sid,source_type:"manual_reply",source_id:id,recipient:"+16025550123",body:"hello",customer_id:null,attachment_ids:[],customer_facing:true,state:"accepted",created_at:"2026-12-21T00:00:00Z",payload_hash:"hash"};
 globalThis.fetch=async(input,init={})=>{
  const url=new URL(String(input)),method=init.method??"GET";
  if(url.hostname==="api.twilio.com"){
   assert.equal(method,"GET");providerReads++;
   return json({sid,account_sid:account,direction:"outbound-api",status:"delivered",to:receipt.recipient,from:"+16025550124",body:"hello",num_segments:"1",num_media:"0",price:"-0.01",price_unit:"USD",date_created:receipt.created_at});
  }
  assert.equal(url.hostname,"sms-test.invalid");
  if(url.pathname.endsWith("/tenant_sms_send_receipts")){
   if(method==="PATCH")return json({});
   return json(receipt);
  }
  if(url.pathname.endsWith("/rpc/get_twilio_subaccount_auth_token"))return json("fixture-token");
  if(url.pathname.endsWith("/business_twilio_accounts"))return json([{id:"account-row",business_id:business,twilio_subaccount_sid:account}]);
  if(url.pathname.endsWith("/twilio_phone_numbers"))return json([]);
  if(url.pathname.endsWith("/twilio_message_usage")){
   if(method==="POST"){assert.equal(usage,null);usage={...JSON.parse(String(init.body)),id:"usage"};return json(usage,201);}
   if(method==="PATCH"){usage={...usage,...JSON.parse(String(init.body))};return json({id:"usage"});}
   return json(usage?[usage]:[]);
  }
  if(url.pathname.endsWith("/rpc/persist_tenant_sms_history")){historyCalls++;return failHistory?json({message:"unavailable"},500):json("history-id");}
  throw new Error("Unexpected request");
 };
 try{
  await assert.rejects(()=>reconcileSmsReceipt(business,account,id),/history/);
  failHistory=false;
  assert.deepEqual(await reconcileSmsReceipt(business,account,id),{sid,status:"delivered"});
  assert.equal(providerReads,2);assert.equal(historyCalls,2);assert.ok(usage);
 }finally{
  globalThis.fetch=originalFetch;
  if(originalUrl===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=originalUrl;
  if(originalKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=originalKey;
 }
});
