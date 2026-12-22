import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {verifyResendBillingSignature} from "../lib/pricing/resendBillingWebhook";

test("Resend billing signature verifies the exact raw body and rejects tampering or stale events",()=>{
 const key=Buffer.from("isolated-test-signing-key"),secret="whsec_"+key.toString("base64");
 const now=Date.now(),timestamp=String(Math.floor(now/1000)),id="evt_test",raw='{"type":"email.delivered"}';
 const signature=createHmac("sha256",key).update(`${id}.${timestamp}.${raw}`).digest("base64");
 const headers=new Headers({"svix-id":id,"svix-timestamp":timestamp,"svix-signature":`v1,invalid v1,${signature}`});
 assert.equal(verifyResendBillingSignature(raw,headers,secret,now),id);
 assert.equal(verifyResendBillingSignature(raw+" ",headers,secret,now),null);
 assert.equal(verifyResendBillingSignature(raw,headers,secret,now+301000),null);
 assert.equal(verifyResendBillingSignature(raw,headers,"whsec_"+Buffer.from("wrong").toString("base64"),now),null);
 assert.equal(verifyResendBillingSignature(raw,new Headers(),secret,now),null);
});
