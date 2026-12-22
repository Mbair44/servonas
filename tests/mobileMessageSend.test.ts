import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
const source=(path:string)=>readFile(path,"utf8");
test("mobile message send delegates to the durable sender after office authorization",async()=>{
 const route=await source("app/api/v1/mobile/businesses/[businessId]/conversations/[conversationKey]/messages/route.ts");
 assert.match(route,/createMobileAuthorizationContext/);
 assert.match(route,/requireMobileCustomerMessagingWorkspace/);
 assert.ok(route.lastIndexOf("await requireMobileCustomerMessagingWorkspace")<route.indexOf("await replyToConversation"));
 assert.match(route,/sendTenantTwilioMessage/);
 assert.match(route,/messageSid/);
 assert.doesNotMatch(route,/accountSid|authToken/i);
});
test("upload and read routes require office messaging authorization",async()=>{
 for(const path of ["conversation-attachments/route.ts","conversations/[conversationKey]/read/route.ts"]){
  const route=await source("app/api/v1/mobile/businesses/[businessId]/"+path);
  assert.match(route,/await requireMobileCustomerMessagingWorkspace/);
 }
});
test("native composer locks uncertain sends and preserves their request identity",async()=>{
 const composer=await source("apps/mobile/components/message-composer.tsx");
 for(const expression of [/requestId\.current\?\?=Crypto\.randomUUID/,/SecureStore\.setItemAsync/,/setRecovery\(\{kind:"pending",requestId:id\}\)/,/Clear record after verification/,/confirmedSubmission\(result\)/])assert.match(composer,expression);
});
