import assert from "node:assert/strict";
import {test} from "node:test";
import {identityFieldFingerprints,identityFieldMismatches} from "../lib/mixedCheckoutIdentity.ts";

test("redacted identity diagnostics identify only changed fields",()=>{
 const secret="fixture-key-at-least-thirty-two-bytes";
 const context={businessId:"tenant",verifiedCheckoutSessionId:"server-session",expiresAt:9999};
 const accepted={window:{email:"fixture@example.test",zipCode:"85295"},account:"acct_fixture",quote:{totalCents:9000,lines:[],snapshot:{}}};
 const expected=identityFieldFingerprints(secret,context,accepted);
 const current=identityFieldFingerprints(secret,context,{...accepted,window:{...accepted.window,zipCode:"85296"}});
 assert.deepEqual(identityFieldMismatches(expected,current),["window.zipCode"]);
 assert.deepEqual(identityFieldMismatches({...expected,unexpected:"client-value"},{...current,unexpected:"changed"}),["window.zipCode"]);
 assert.equal(Object.values(expected).some(value=>value.includes("fixture")),false);
});
