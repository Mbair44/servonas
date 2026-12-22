import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {focusMessageInput} from "../apps/mobile/lib/messageKeyboard";

test("touch focuses an editable field once and never unlocks a pending send",()=>{
 let focused=false,calls=0;
 const input={isFocused:()=>focused,focus:()=>{focused=true;calls++;}};
 focusMessageInput(null,true);
 focusMessageInput(input,false);
 assert.equal(calls,0);
 focusMessageInput(input,true);
 focusMessageInput(input,true);
 assert.equal(calls,1);
 focusMessageInput(input,false);
 assert.equal(calls,1);
});

test("shared composer keeps multiline return separate from explicit send",async()=>{
 const source=await readFile("apps/mobile/components/message-composer.tsx","utf8");
 for(const pattern of [/multiline submitBehavior="newline" showSoftInputOnFocus/,/onTouchStart=\{\(\)=>focusMessageInput\(inputRef.current,!busy&&!uncertain\)\}/,
  /editable=\{!busy&&!uncertain\}/,/onPress=\{\(\)=>void send\(\)\}/,/SecureStore.setItemAsync/,/idempotencyKey:requestId.current/,
  /setUncertain\(true\)/,/uploadToSignedUrl/])assert.match(source,pattern);
 assert.doesNotMatch(source,/onSubmitEditing=/);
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
