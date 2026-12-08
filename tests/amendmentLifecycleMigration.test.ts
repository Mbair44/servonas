import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
const read=(path:string)=>readFile(new URL(`../${path}`,import.meta.url),"utf8");

test("lifecycle migration preserves every legacy staged amendment status",async()=>{
 const [migration,legacy]=await Promise.all([read("supabase/migrations/20261208000200_booking_amendment_lifecycle_foundation.sql"),read("supabase/migrations/20260921000200_staged_booking_item_amendments.sql")]);
 const statuses=["pending_payment","payment_processing","applying","paid","applied","failed","cancelled","expired","application_failed"];
 for(const status of statuses){assert.match(legacy,new RegExp(status));assert.match(migration,new RegExp(status));}
});
test("proposal fingerprint is not an identity uniqueness constraint",async()=>{
 const migration=await read("supabase/migrations/20261208000200_booking_amendment_lifecycle_foundation.sql");
 assert.match(migration,/drop index if exists public\.booking_amendments_proposal_fingerprint_idx/);
 assert.match(migration,/unique\(booking_id,idempotency_key\)/);
 assert.doesNotMatch(migration,/create unique index[\s\S]*proposal_fingerprint/);
});
