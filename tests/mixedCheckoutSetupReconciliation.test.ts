import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const migration=readFileSync("supabase/migrations/20261204000150_rental_setup_checkout_integrity.sql","utf8");

test("setup reconciliation normalizes SQL NULL, JSON null, and absent setup fields",()=>{
  assert.match(migration,/nullif\(p_quote#>'\{snapshot,setupService\}','null'::jsonb\) is distinct from nullif\(p_quote->'setupService','null'::jsonb\)/);
  assert.match(migration,/Accepted setup service does not reconcile/);
  assert.match(migration,/p_quote#>'\{setupService,selected\}'='true'::jsonb/);
});

test("selected setup service remains subject to strict reconciliation",()=>{
  const guard=migration.slice(migration.indexOf("if nullif(p_quote#>"),migration.indexOf("end if;",migration.indexOf("if nullif(p_quote#>")));
  assert.match(guard,/feeCents/);
  assert.match(guard,/serviceId/);
  assert.match(guard,/rental_setup_service/);
  assert.match(guard,/jsonb_array_elements/);
});
