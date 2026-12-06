import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const migration=readFileSync("supabase/migrations/20261206000100_restore_rental_setup_pricing_rpc.sql","utf8");

test("setup pricing RPC is atomic and authorization-safe",()=>{
  assert.match(migration,/security definer\s+set search_path = public, pg_catalog/);
  assert.match(migration,/public\.has_business_role\(p_business_id, array\['owner','admin'\]\)/);
  assert.match(migration,/public\.is_servonas_platform_admin\(\)/);
  assert.match(migration,/pg_advisory_xact_lock/);
  assert.match(migration,/product_overrides = excluded\.product_overrides/);
  assert.match(migration,/grant execute on function public\.save_rental_setup_service_settings/);
});
