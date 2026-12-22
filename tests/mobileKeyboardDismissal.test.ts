import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

const read=(path:string)=>readFile(path,"utf8");

test("shared mobile screens dismiss keyboards and remain scrollable while editing",async()=>{
 const ui=await read("apps/mobile/components/mobile-ui.tsx");
 assert.match(ui,/TouchableWithoutFeedback onPress=\{Keyboard\.dismiss\}/);
 assert.match(ui,/keyboardShouldPersistTaps="handled"/);
 assert.match(ui,/keyboardDismissMode=\{Platform\.OS==="ios"\?"interactive":"on-drag"\}/);
});

test("customer and booking forms expose completion actions without losing draft values",async()=>{
 const customer=await read("apps/mobile/app/(office)/bookings/[businessId]/new.tsx");
 const details=await read("apps/mobile/components/booking-details.tsx");
 assert.match(customer,/value=\{newCustomer\[key\]\}/);
 assert.match(customer,/returnKeyType=\{key==="phone"\?"done":"next"\}/);
 assert.match(customer,/onSubmitEditing=\{key==="phone"\?Keyboard\.dismiss:undefined\}/);
 assert.match(customer,/behavior=\{Platform\.OS==="ios"\?"padding":"height"\}/);
 assert.match(details,/returnKeyType=\{keyboard\s*\?\s*"done"\s*:\s*undefined\}/);
 assert.match(details,/onSubmitEditing=\{keyboard\s*\?\s*Keyboard\.dismiss\s*:\s*undefined\}/);
});

test("job notes are keyboard-aware and messaging keeps #91 scroll behavior",async()=>{
 const job=await read("apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx");
 const messages=await read("apps/mobile/app/(office)/messages/[businessId].tsx");
 assert.match(job,/KeyboardAvoidingView/);
 assert.match(job,/keyboardVerticalOffset=\{0\}/);
 assert.match(job,/value=\{note\}/);
 assert.match(messages,/inverted maintainVisibleContentPosition/);
 assert.match(messages,/history\.fetchNextPage/);
 assert.match(messages,/keyboardShouldPersistTaps="handled"/);
});
