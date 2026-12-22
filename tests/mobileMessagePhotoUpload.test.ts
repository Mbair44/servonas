import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {decodeMessagePhoto,maxMessagePhotoBytes,messageBytesFit,messagePhotoFits,nextPhotoOrdinal} from "../apps/mobile/lib/messagePhotoUpload";

const jpeg=Buffer.from([255,216,255,224,0,2,255,217]);
test("picker JPEG bytes are validated and bounded independently of source MIME or size",()=>{
 assert.deepEqual(Buffer.from(decodeMessagePhoto(jpeg.toString("base64"))),jpeg);
 for(const input of [null,"","!!!!","abc",Buffer.from("not a JPEG").toString("base64"),
  Buffer.from([137,80,78,71,13,10,26,10]).toString("base64")])assert.throws(()=>decodeMessagePhoto(input));
 assert.throws(()=>decodeMessagePhoto("A".repeat(Math.ceil(maxMessagePhotoBytes/3)*4+4)));
 assert.equal(nextPhotoOrdinal([0,2]),1);
 assert.equal(messagePhotoFits([3*1024*1024],2*1024*1024),true);
 assert.equal(messagePhotoFits([3*1024*1024],3*1024*1024),false);
 assert.equal(messageBytesFit([maxMessagePhotoBytes-3],"éé"),false);
 assert.equal(messageBytesFit([maxMessagePhotoBytes-4],"😀"),true);
});

test("actual Storage SDK sends raw bytes with image/jpeg for signed uploads",async()=>{
 const require=createRequire(new URL("../apps/mobile/package.json",import.meta.url));
 const {createClient}=require("@supabase/supabase-js") as typeof import("@supabase/supabase-js");
 let request: {url:string;init:RequestInit}|null=null;
 const client=createClient("https://example.supabase.co","test-anon-key",{
  auth:{persistSession:false,autoRefreshToken:false},
  global:{fetch:async(input,init)=>{
   request={url:String(input),init:init!};
   return new Response(JSON.stringify({Key:"customer-message-media/test/drafts/photo.jpg"}),{status:200,headers:{"content-type":"application/json"}});
  }}
 });
 const bytes=decodeMessagePhoto(jpeg.toString("base64"));
 const result=await client.storage.from("customer-message-media").uploadToSignedUrl("test/drafts/photo.jpg","fake-token",bytes,{contentType:"image/jpeg"});
 assert.equal(result.error,null);
 const captured=request as unknown as {url:string;init:RequestInit};
 assert.match(captured.url,/object\/upload\/sign\/customer-message-media\/test\/drafts\/photo.jpg\?token=fake-token/);
 assert.equal(new Headers(captured.init.headers).get("content-type"),"image/jpeg");
 assert.ok(captured.init.body instanceof ArrayBuffer);
 assert.deepEqual(Buffer.from(captured.init.body as ArrayBuffer),jpeg);
});
