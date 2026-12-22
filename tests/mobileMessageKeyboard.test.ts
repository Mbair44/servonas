import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

test("shared composer uses native multiline input and explicit send without forced focus",async()=>{
 const source=await readFile("apps/mobile/components/message-composer.tsx","utf8");
 for(const pattern of [/multiline submitBehavior="newline" showSoftInputOnFocus/,/editable=\{editable\}/,
  /onPress=\{\(\)=>void send\(\)\}/,/SecureStore.setItemAsync/,/idempotencyKey:id/,/uploadToSignedUrl/])assert.match(source,pattern);
 assert.doesNotMatch(source,/onSubmitEditing=|onTouchStart=|focusMessageInput/);
});

test("office and assigned-job screens retain keyboard avoidance and dismiss on departure",async()=>{
 const office=await readFile("apps/mobile/app/(office)/messages/[businessId].tsx","utf8");
 const job=await readFile("apps/mobile/app/(protected)/job-message/[businessId]/[jobId].tsx","utf8");
 for(const screen of [office,job]){
  assert.match(screen,/<KeyboardAvoidingView/);
  assert.match(screen,/<MessageComposer/);
  assert.match(screen,/useFocusEffect\(useCallback\(\(\)=>\(\)=>Keyboard.dismiss\(\)/);
  assert.match(screen,/<TouchableWithoutFeedback onPress=\{Keyboard.dismiss\}/);
 }
 assert.match(office,/<TextInput value=\{search\} onChangeText=\{setSearch\}/);
 assert.match(job,/sendJobCustomerMessage\(businessId,jobId,input\)/);
});
