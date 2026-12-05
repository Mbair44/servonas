import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

test("mobile conversations keep message position stable across refreshes and history pagination",async()=>{
 const source=await readFile("apps/mobile/app/(office)/messages/[businessId].tsx","utf8");
 assert.match(source,/refetchInterval:selected\?30_000:false/);
 assert.match(source,/scrollToLatest\(false\)/);
 assert.match(source,/nearBottomRef\.current\)scrollToLatest\(true\)/);
 assert.match(source,/setHasNewMessages\(true\)/);
 assert.match(source,/restoreOlderRef\.current=\{offset:messageOffsetRef\.current,contentHeight:messageContentHeightRef\.current\}/);
 assert.match(source,/offset\+delta/);
 assert.match(source,/keyboardDidShow/);
 assert.match(source,/keyboardDidHide/);
 assert.match(source,/behavior=\{Platform\.OS==="ios"\?"padding":"height"\}/);
});

test("mobile conversation preserves native sending and attachment behavior",async()=>{
 const source=await readFile("apps/mobile/app/(office)/messages/[businessId].tsx","utf8");
 assert.match(source,/requestId\?\?Crypto\.randomUUID\(\)/);
 assert.match(source,/uploadToSignedUrl/);
 assert.match(source,/requestCameraPermissionsAsync/);
 assert.match(source,/requestMediaLibraryPermissionsAsync/);
 assert.match(source,/markMobileConversationRead/);
});
