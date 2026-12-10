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
test("setup evidence write paths are trusted, idempotent, and non-committing",async()=>{
 const migration=await read("supabase/migrations/20261210000700_ticket39_amendment_evidence_write_paths.sql");
 for(const name of ["persist_booking_amendment_financial_snapshot","create_booking_amendment_refund_intent","persist_booking_amendment_fulfillment_revision"])assert.match(migration,new RegExp(`function public\\.${name}`));
 assert.match(migration,/auth\.role\(\)<>'service_role'/);
 assert.match(migration,/Conflicting refund intent retry/);
 assert.doesNotMatch(migration,/update public\.bookings/);
 assert.doesNotMatch(migration,/create or replace function public\.commit_booking_amendment/);
});
test("atomic setup commit locks identities and keeps provider work outside SQL",async()=>{
 const migration=await read("supabase/migrations/20261210000800_ticket39_atomic_setup_amendment_commit.sql");
 assert.match(migration,/create or replace function public\.commit_booking_amendment_setup/);
 assert.match(migration,/pg_advisory_xact_lock/);
 assert.match(migration,/Valid customer acceptance is required/);
 assert.match(migration,/status='committed'/);
 assert.match(migration,/booking_change_audit/);
 assert.doesNotMatch(migration,/stripe\.refunds/);
 assert.doesNotMatch(migration,/http/i);
});
test("phase 5 preflight is read-only and preserves historical evidence",async()=>{
 const sql=await read("docs/jira39-phase5-production-preflight.sql");
 assert.match(sql,/READ ONLY/);
 assert.match(sql,/booking_amendment_financial_adjustments/);
 assert.match(sql,/commit_booking_amendment_setup/);
 assert.match(sql,/Never delete accepted snapshots/);
 assert.doesNotMatch(sql.split("\n").filter(line=>!line.trim().startsWith("--")).join("\n"),/^\s*(insert|update|delete|alter|drop|truncate)\s+/im);
});
