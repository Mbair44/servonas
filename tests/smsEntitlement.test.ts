import test from "node:test";
import assert from "node:assert/strict";
import {requireSmsMessagingEntitlement} from "../lib/twilio/smsEntitlement.ts";

test("SMS respects active tier capabilities and blocks suspended entitlements",async()=>{
 const originalFetch=globalThis.fetch,url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 process.env.NEXT_PUBLIC_SUPABASE_URL="https://sms-test.invalid";process.env.SUPABASE_SERVICE_ROLE_KEY="fixture";
 let entitlement:Record<string,unknown>|null=null;
 globalThis.fetch=async(input,init)=>{
  assert.equal(new URL(String(input)).pathname,"/rest/v1/business_entitlements");
  assert.ok(!init?.method||init.method==="GET");
  return new Response(JSON.stringify(entitlement?[entitlement]:[]),{status:200,headers:{"content-type":"application/json"}});
 };
 try{
  const base={id:"e",business_id:"b",starts_at:"2020-01-01T00:00:00Z",ends_at:null};
  await requireSmsMessagingEntitlement("b");
  entitlement={...base,entitlement_key:"starter",status:"active"};
  await assert.rejects(()=>requireSmsMessagingEntitlement("b"),/not included/);
  entitlement={...base,entitlement_key:"growth",status:"active"};
  await requireSmsMessagingEntitlement("b");
  entitlement={...base,entitlement_key:"scale",status:"suspended"};
  await assert.rejects(()=>requireSmsMessagingEntitlement("b"),/not included/);
 }finally{
  globalThis.fetch=originalFetch;
  if(url===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=url;
  if(key===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=key;
 }
});
