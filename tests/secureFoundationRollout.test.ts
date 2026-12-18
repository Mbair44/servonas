import test from "node:test";
import assert from "node:assert/strict";
import {isSecureFoundationPaused} from "../lib/secureFoundationRollout";

test("secure foundation operations fail closed unless the operator resumes them",async()=>{
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const originalFetch=globalThis.fetch;
 try{
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  assert.equal(await isSecureFoundationPaused(),true);
  process.env.NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:54321";
  process.env.SUPABASE_SERVICE_ROLE_KEY="local-test-key";
  for(const [body,status,paused] of [
   [JSON.stringify([{paused:true}]),200,true],
   [JSON.stringify([{paused:false}]),200,false],
   ["[]",200,true],
   [JSON.stringify({message:"unavailable"}),503,true]
  ] as const){
   globalThis.fetch=async(_input,init)=>{
    assert.equal(init?.cache,"no-store");
    return new Response(body,{status,headers:{"content-type":"application/json"}});
   };
   assert.equal(await isSecureFoundationPaused(),paused);
  }
  globalThis.fetch=async()=>{throw new Error("offline");};
  assert.equal(await isSecureFoundationPaused(),true);
 }finally{
  globalThis.fetch=originalFetch;
  if(url===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=url;
  if(key===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=key;
 }
});
