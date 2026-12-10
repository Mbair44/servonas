import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("ticket39 setup RPC aggregates only per-product setup lines",()=>{
 const source=readFileSync(new URL("../supabase/migrations/20261209001005_ticket39_setup_aggregate_filter.sql",import.meta.url),"utf8");
 assert.match(source,/sum\(\(x\.line->>'amountCents'\)::bigint\) filter \(where starts_with\(x\.line->>'id','rental_setup_service:'\)\)/);
 assert.match(source,/sum\(\(x\.line->>'taxCents'\)::bigint\) filter \(where starts_with\(x\.line->>'id','rental_setup_service:'\)\)/);
 assert.match(source,/Unexpected setup aggregate definition/);
});
