import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";

const page=readFileSync(new URL("../app/app/[businessSlug]/booking/delivery/page.tsx",import.meta.url),"utf8");
const action=readFileSync(new URL("../app/app/[businessSlug]/booking/actions.ts",import.meta.url),"utf8");

test("delivery rule editor hydrates persisted rule state",()=>{
 assert.match(page,/name="ruleId"/);assert.match(page,/rule\.minimum_rental_subtotal_cents/);
 assert.match(page,/defaultChecked=\{rule\.active===true\}/);assert.match(page,/defaultChecked=\{\(rule\.categories\?\?\[\]\)\.includes\(category\)\}/);
 assert.match(page,/rule\.city_overrides/);assert.match(page,/saved===null\?"inherit":saved===0\?"free"/);
});

test("delivery rule save preserves the existing row and writes city overrides",()=>{
 assert.match(action,/\.upsert\(payload,\{onConflict:"id"\}\)/);assert.match(action,/city_overrides:cityOverrides/);assert.match(action,/formData\.has\(`cityRemove_\$\{suffix\}`\)/);
 assert.match(action,/delivery_fee_override_cents:overrideMode==="inherit"\?null:overrideMode==="free"\?0/);
});
