import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
test("inverted history preserves position and supports older pages",async()=>{
 const source=await readFile("apps/mobile/app/(office)/messages/[businessId].tsx","utf8");
 assert.match(source,/refetchInterval:selected\?30_000:false/);
 assert.match(source,/inverted maintainVisibleContentPosition/);
 assert.match(source,/history\.fetchNextPage/);
 assert.match(source,/behavior=\{Platform\.OS==="ios"\?"padding":"height"\}/);
});
test("composer offers explicit send and native photo sources",async()=>{
 const source=await readFile("apps/mobile/components/message-composer.tsx","utf8");
 for(const expression of [/requestCameraPermissionsAsync/,/requestMediaLibraryPermissionsAsync/,/uploadToSignedUrl/,/onPress=\{\(\)=>void send\(\)\}/])assert.match(source,expression);
});
