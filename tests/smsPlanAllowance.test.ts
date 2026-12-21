import test from "node:test";
import assert from "node:assert/strict";
import {getMessagingPlanForBusiness} from "../lib/twilio/messageUsage.ts";

test("paid SMS allowances require an active mapping for the exact subscription price",async()=>{
 const originalFetch=globalThis.fetch,url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 process.env.NEXT_PUBLIC_SUPABASE_URL="https://sms-test.invalid";process.env.SUPABASE_SERVICE_ROLE_KEY="fixture";
 let mapped=false;
 const json=(value:unknown)=>new Response(JSON.stringify(value),{status:200,headers:{"content-type":"application/json"}});
 globalThis.fetch=async(input,init)=>{
  const request=new URL(String(input));assert.ok(!init?.method||init.method==="GET");
  if(request.pathname.endsWith("/business_platform_subscriptions"))return json([{stripe_price_id:"price_fixture"}]);
  if(request.pathname.endsWith("/messaging_usage_plan_configs")){
   assert.equal(request.searchParams.get("stripe_price_id"),"eq.price_fixture");
   assert.equal(request.searchParams.get("active"),"eq.true");
   return json(mapped?[{plan_key:"growth",included_outbound_sms_segments:250}]:[]);
  }
  throw new Error("Unexpected request");
 };
 try{
  await assert.rejects(()=>getMessagingPlanForBusiness("tenant"),/not configured/);
  mapped=true;
  assert.deepEqual(await getMessagingPlanForBusiness("tenant"),{plan_key:"growth",included_outbound_sms_segments:250});
 }finally{
  globalThis.fetch=originalFetch;
  if(url===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=url;
  if(key===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=key;
 }
});
