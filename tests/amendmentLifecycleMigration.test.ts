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
test("PR 1 persistence migration keeps evidence immutable and financially non-actionable",async()=>{
 const migration=await read("supabase/migrations/20261209000100_booking_amendment_persistent_lifecycle.sql");
 assert.match(migration,/create table public\.booking_amendment_revisions/);
 assert.match(migration,/create table public\.booking_amendment_acceptances/);
 assert.match(migration,/create table public\.booking_amendment_recovery_claims/);
 assert.match(migration,/unique\(business_id,amendment_id,idempotency_key\)/);
 assert.doesNotMatch(migration,/unique\(business_id,amendment_id,proposal_fingerprint\)/);
 assert.match(migration,/Amendment evidence is immutable/);
 assert.match(migration,/Financial lifecycle states are unavailable in PR 1/);
 assert.match(migration,/Recovery evidence requires an existing recovery-required amendment/);
 assert.doesNotMatch(migration,/create or replace function public\.commit_booking_amendment/);
});
