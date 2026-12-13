import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const migration=readFileSync("supabase/migrations/20261208000400_fix_mixed_checkout_setup_null_reconciliation.sql","utf8");

test("setup reconciliation normalizes SQL NULL, JSON null, and absent setup fields",()=>{
  assert.ok(migration.includes("corrected text := 'nullif(p_quote#>''{snapshot,setupService}'',''null''::jsonb) is distinct from nullif(p_quote->''setupService'',''null''::jsonb)'"));
  assert.ok(migration.includes("occurrences <> 1"));
  assert.ok(migration.includes("position(corrected in updated) = 0"));
});

test("selected setup service remains subject to strict reconciliation",()=>{
  assert.match(migration,/accept_mixed_checkout_quote\(uuid,uuid,jsonb,jsonb,text\)/);
  assert.ok(migration.includes("Corrected setup-service comparison verification failed"));
});
