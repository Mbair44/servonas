import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("server-derived amendment commit accepts identities, not client totals",()=>{
 const sql=readFileSync(new URL("../supabase/migrations/20261210001200_ticket39_server_derived_amendment_commit.sql",import.meta.url),"utf8");
 assert.match(sql,/commit_booking_amendment_setup_derived\(\n p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid/);
 assert.match(sql,/proposed_financial_snapshot/);
 assert.match(sql,/Accepted financial evidence is incomplete/);
 assert.match(sql,/Accepted amendment evidence is required/);
 assert.match(sql,/lock_booking_financial_operations/);
 assert.doesNotMatch(sql,/p_new_total_cents/);
});
