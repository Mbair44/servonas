import test from "node:test";
import assert from "node:assert/strict";
import {parseAuthorizationReminderDraft} from "./authorizationReminderDraft.ts";
test("reminder drafts have no implicit schedule and normalize selected rules",()=>{
 assert.deepEqual(parseAuthorizationReminderDraft([]),[]);
 assert.deepEqual(parseAuthorizationReminderDraft(["after_rental","after_24_hours","after_rental"]),["after_24_hours","after_rental"]);
 assert.throws(()=>parseAuthorizationReminderDraft(["enable"]));
 assert.throws(()=>parseAuthorizationReminderDraft([new Blob() as File]));
});
