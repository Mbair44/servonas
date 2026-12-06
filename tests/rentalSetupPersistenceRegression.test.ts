import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const editor=readFileSync("components/RentalSetupServiceEditor.tsx","utf8");
const action=readFileSync("app/app/[businessSlug]/booking/actions.ts","utf8");

test("rental setup editor submits visible product overrides and preserves post-save state",()=>{
 assert.match(editor,/name=\{`setupProductMode_\$\{product\.id\}`\}/);
 assert.match(editor,/name=\{`setupProductPrice_\$\{product\.id\}`\}/);
 assert.match(editor,/name="setupMinimum"/);
 assert.doesNotMatch(editor,/key=\{state\.savedAt\?\?"initial"\}/);
});

test("rental setup action forwards submitted ids and verifies every submitted override",()=>{
 assert.match(action,/p_submitted_product_ids:submittedProductIds/);
 assert.match(action,/p_submitted_product_overrides:submittedProductOverrides/);
 assert.match(action,/submittedProductIds\.every\(id=>/);
 assert.match(action,/readback did not match submitted pricing/);
});
