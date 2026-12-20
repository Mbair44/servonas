import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const root=process.env.PGLITE_TEST_ROOT;
test("rental deposit attempt migration and state transitions", {skip:!root},async()=>{
 const {PGlite}=await import(`${root}/dist/index.js`);
 const db=new PGlite();
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create table businesses(id uuid primary key);
   create table bookings(id uuid primary key,business_id uuid,status text,deposit_cents bigint,amount_paid_cents bigint,balance_due_cents bigint default 5000,job_id uuid,payment_reconciliation_status text,stripe_checkout_session_id text,payment_request_expires_at timestamptz,payment_request_never_expires boolean default false);
   create table booking_manage_tokens(booking_id uuid,revoked_at timestamptz,source text not null default 'system');
   create unique index booking_manage_tokens_one_active on booking_manage_tokens(booking_id) where revoked_at is null;
create schema auth;
create function auth.role() returns text language sql as $$select 'service_role'::text$$;
create table p0_booking_checkout_claims(id uuid primary key default gen_random_uuid(),business_id uuid,booking_id uuid,amount_cents bigint,request_key text,session_id text,status text default 'active',updated_at timestamptz default now());
create unique index one_p0_claim on p0_booking_checkout_claims(business_id,booking_id) where status='active';
create table payments(business_id uuid,booking_id uuid,job_id uuid,status text);
create function lock_booking_financial_operations(uuid,uuid) returns void language sql as $$select pg_advisory_xact_lock(hashtextextended($1::text||':'||$2::text,0))$$;
   create table platform_fee_reservations(id uuid primary key,business_id uuid);
   create function release_platform_fee_reservation(uuid,text,text) returns boolean language sql as $$select true$$;
  `);
  const p0=await readFile(new URL("../supabase/migrations/20261217060002_p0_checkout_collection_coordination.sql",import.meta.url),"utf8");
  await db.exec(p0.slice(p0.indexOf("create function public.claim_p0_booking_checkout"),p0.indexOf("create function public.guard_p0_collection_claims")));
  await db.exec(await readFile(new URL("../supabase/migrations/20261220175833_rental_deposit_checkout_attempts.sql",import.meta.url),"utf8"));
  const business="00000000-0000-0000-0000-000000000001",booking="00000000-0000-0000-0000-000000000002";
  await db.query("insert into businesses values($1)",[business]);
  await db.query("insert into bookings(id,business_id,status,deposit_cents,amount_paid_cents) values($1,$2,'pending_payment',15000,0)",[booking,business]);
  const claim=async()=> (await db.query("select id from claim_rental_deposit_attempt($1,$2,'acct_test',15000)",[business,booking])).rows[0].id;
  const id=await claim();assert.equal(await claim(),id);
  const call=async(sql:string,args:unknown[]) => (await db.query(sql,args)).rows[0].ok;
  assert.equal(await call("select finish_rental_deposit_attempt($1,$2,$3,'cs_1',null,true,true) ok",[business,booking,id]),true);
  assert.equal(await call("select retire_rental_deposit_attempt($1,$2,$3,'wrong',null) ok",[business,booking,id]),false);
  assert.equal(await call("select retire_rental_deposit_attempt($1,$2,$3,'cs_1',null) ok",[business,booking,id]),true);
  const next=await claim();assert.notEqual(next,id);
  await db.query("update bookings set amount_paid_cents=15000 where id=$1",[booking]);
  assert.equal(await call("select finish_rental_deposit_attempt($1,$2,$3,'cs_2',null,true,true) ok",[business,booking,next]),false);
  await assert.rejects(claim(),/paid or booking changed/);
  const legacy="00000000-0000-0000-0000-000000000003";
  await db.query("insert into bookings(id,business_id,status,deposit_cents,amount_paid_cents,stripe_checkout_session_id) values($1,$2,'pending_payment',15000,0,'cs_legacy')",[legacy,business]);
  const oldClaim=(await db.query("select claim_p0_booking_checkout($1,$2,15000,'old-request') id",[business,legacy])).rows[0].id;
  await db.query("update p0_booking_checkout_claims set session_id='cs_legacy' where id=$1",[oldClaim]);
  const adopted=(await db.query("select * from claim_rental_deposit_attempt($1,$2,'acct_test',15000)",[business,legacy])).rows[0];
  assert.equal(adopted.session_id,"cs_legacy");assert.equal(adopted.checkout_claim_id,oldClaim);
  await assert.rejects(db.query("select claim_rental_deposit_attempt($1,$2,'acct_test',15000)",[booking,legacy]));
  // Existing and newly created attempts must both stop when reconciliation is required.
  await db.query("update bookings set payment_reconciliation_status='reconciliation_required' where id=$1",[legacy]);
  await assert.rejects(db.query("select claim_rental_deposit_attempt($1,$2,'acct_test',15000)",[business,legacy]),/requires reconciliation/);
  assert.equal(await call("select finish_rental_deposit_attempt($1,$2,$3,'cs_legacy',null,true,true) ok",[business,legacy,adopted.id]),false);
  const queued=(await db.query("select session_id from rental_deposit_session_revocations where booking_id=$1",[legacy])).rows;
  assert.equal(queued[0].session_id,"cs_legacy");
  const racing="00000000-0000-0000-0000-000000000004";
  await db.query("insert into bookings(id,business_id,status,deposit_cents,amount_paid_cents) values($1,$2,'pending_payment',15000,0)",[racing,business]);
  const racingAttempt=(await db.query("select id from claim_rental_deposit_attempt($1,$2,'acct_test',15000)",[business,racing])).rows[0].id;
  await db.query("update bookings set payment_reconciliation_status='reconciliation_required' where id=$1",[racing]);
  assert.equal(await call("select finish_rental_deposit_attempt($1,$2,$3,'cs_race',null,true,true) ok",[business,racing,racingAttempt]),false);
  assert.equal((await db.query("select session_id from rental_deposit_session_revocations where booking_id=$1",[racing])).rows[0].session_id,"cs_race");
  await assert.rejects(db.query("select claim_rental_deposit_attempt($1,$2,'acct_test',15000)",[business,racing]),/requires reconciliation/);
  // Leases prevent duplicate work and permit a failed item to move behind other due rows.
  await db.query("insert into rental_deposit_session_revocations(business_id,booking_id,session_id) values($1,$2,'cs_due_a'),($1,$2,'cs_due_b')",[business,racing]);
  const lease=(await db.query("select * from claim_rental_deposit_revocations($1,$2,1)",[business,racing])).rows[0] as any;
  assert.ok(lease.lease_token);assert.equal(lease.attempt_count,1);
  const second=(await db.query("select * from claim_rental_deposit_revocations($1,$2,10)",[business,racing])).rows as any[];
  assert.equal(second.length,2);assert.ok(second.every(row=>row.session_id!==lease.session_id));
  await db.query("update rental_deposit_session_revocations set lease_until=now()-interval '1 second' where business_id=$1 and booking_id=$2",[business,racing]);
  const recovered=(await db.query("select * from claim_rental_deposit_revocations($1,$2,10)",[business,racing])).rows as any[];
  assert.equal(recovered.length,3);assert.ok(recovered.every(row=>row.attempt_count===2));
  assert.equal(await call("select has_function_privilege('authenticated','claim_rental_deposit_revocations(uuid,uuid,integer)','execute') ok",[]),false);
  assert.equal(await call("select has_function_privilege('authenticated','claim_rental_deposit_attempt(uuid,uuid,text,bigint)','execute') ok",[]),false);
 }finally{await db.close();}
});
