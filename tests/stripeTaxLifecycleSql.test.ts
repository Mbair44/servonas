import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

test("forward-only ledger queues once and reserves refund allocations",async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create table businesses(id uuid primary key);
 create table bookings(id uuid primary key,business_id uuid,tax_snapshot jsonb,tax_cents bigint,created_at timestamptz default now());
 create table payments(id uuid primary key,business_id uuid,booking_id uuid,provider text,provider_account_id text,provider_payment_intent_id text,status text);
 create table payment_refunds(id uuid primary key,business_id uuid,payment_id uuid,status text,amount_cents bigint);
 create table business_payment_accounts(business_id uuid,provider text,provider_account_id text);
 create table booking_amendment_revisions(id uuid primary key,business_id uuid,booking_id uuid,amendment_id uuid,status text);
 create table booking_amendment_financial_adjustments(business_id uuid,revision_id uuid,tax_adjustment_cents bigint);
 create table booking_amendment_financial_snapshots(business_id uuid,revision_id uuid,tax_snapshot jsonb);
 create table booking_amendments(id uuid,business_id uuid,stripe_payment_intent_id text);
 `);
 await db.exec(await readFile(new URL("../supabase/migrations/20261216000100_jira8_forward_tax_lifecycle.sql",import.meta.url),"utf8"));
 const b="00000000-0000-0000-0000-000000000001",k="00000000-0000-0000-0000-000000000002",p="00000000-0000-0000-0000-000000000003",r="00000000-0000-0000-0000-000000000004";
 const evidence={version:1,recognition:"first_successful_payment",startAt:"2020-01-01T00:00:00Z",connectedAccountId:"acct_123",calculationId:"taxcalc_1",displayMode:"exclusive",taxCents:83,lines:[{reference:"rent",amountCents:1000,taxCents:83}]};
 await db.query("insert into businesses values ($1)",[b]);
 await db.query("insert into business_payment_accounts values ($1,'stripe','acct_123')",[b]);
 await db.query("insert into bookings(id,business_id,tax_snapshot,tax_cents) values ($1,$2,$3,83)",[k,b,{calculationId:"taxcalc_1",taxLifecycle:evidence}]);
 await db.query("insert into payments values ($1,$2,$3,'stripe','acct_123','pi_1','succeeded')",[p,b,k]);
 await db.query("update payments set status='succeeded' where id=$1",[p]);
 assert.equal((await db.query<{n:number}>("select count(*)::int n from stripe_tax_lifecycle_jobs")).rows[0].n,1);
 const claimed=await db.query<{id:string;lease_token:string}>("select * from claim_forward_tax_job()");
 await db.query("select finish_forward_tax_job($1,$2,'posted','tax_1',null)",[claimed.rows[0].id,claimed.rows[0].lease_token]);
 await db.query("insert into payment_refunds values ($1,$2,$3,'succeeded',543)",[r,b,p]);
 await db.query("select allocate_forward_tax_refund($1,$2,$3,0)",[b,r,[{reference:"rent",amountCents:500,taxCents:43}]]);
 await assert.rejects(()=>db.query("select allocate_forward_tax_refund($1,$2,$3,0)",[b,r,[{reference:"rent",amountCents:500,taxCents:42}]]));
 const r2="00000000-0000-0000-0000-000000000005";
 await db.query("insert into payment_refunds values ($1,$2,$3,'succeeded',600)",[r2,b,p]);
 await assert.rejects(()=>db.query("select allocate_forward_tax_refund($1,$2,$3,0)",[b,r2,[{reference:"rent",amountCents:550,taxCents:50}]]));
 const old="00000000-0000-0000-0000-000000000006",oldPayment="00000000-0000-0000-0000-000000000007";
 await db.query("insert into bookings(id,business_id,tax_snapshot,tax_cents,created_at) values ($1,$2,$3,83,'2019-01-01')",[old,b,{calculationId:"taxcalc_old",taxLifecycle:evidence}]);
 await db.query("insert into payments values ($1,$2,$3,'stripe','acct_123','pi_old','succeeded')",[oldPayment,b,old]);
 assert.equal((await db.query<{n:number}>("select count(*)::int n from stripe_tax_lifecycle_jobs where source_id=$1",[old])).rows[0].n,0);
 const rev="00000000-0000-0000-0000-000000000008",amend="00000000-0000-0000-0000-000000000009",pay2="00000000-0000-0000-0000-000000000010";
 await db.query("insert into booking_amendments values ($1,$2,'pi_2')",[amend,b]);
 await db.query("insert into booking_amendment_revisions values ($1,$2,$3,$4,'ready_to_commit')",[rev,b,k,amend]);
 await db.query("insert into booking_amendment_financial_adjustments values ($1,$2,10)",[b,rev]);
 const delta={version:1,connectedAccountId:"acct_123",calculationId:"taxcalc_2",displayMode:"exclusive",taxCents:10,lines:[{reference:"setup",amountCents:120,taxCents:10}]};
 await db.query("insert into booking_amendment_financial_snapshots values ($1,$2,$3)",[b,rev,{calculationId:"taxcalc_2",taxLifecycleAmendment:delta}]);
 await db.query("insert into payments values ($1,$2,$3,'stripe','acct_123','pi_2','succeeded')",[pay2,b,k]);
 await db.query("update booking_amendment_revisions set status='committed' where id=$1",[rev]);
 const amendment=await db.query<{status:string}>("select status from stripe_tax_lifecycle_jobs where kind='amendment' and source_id=$1",[rev]);
 assert.equal(amendment.rows[0].status,"pending");
 await assert.rejects(()=>db.query("select allocate_forward_tax_refund($1,$2,$3,0,$4)",["00000000-0000-0000-0000-000000000099",r,[{reference:"rent",amountCents:500,taxCents:43}],claimed.rows[0].id]));
 await db.exec("update stripe_tax_lifecycle_jobs set status='review' where status='pending'");
 await db.query("update stripe_tax_lifecycle_jobs set status='retry',first_attempt_at=now()-interval '24 hours',next_attempt_at=now() where id=$1",[claimed.rows[0].id]);
 assert.equal((await db.query("select * from claim_forward_tax_job()")).rows.length,0);
 assert.equal((await db.query<{status:string}>("select status from stripe_tax_lifecycle_jobs where id=$1",[claimed.rows[0].id])).rows[0].status,"review");
 }finally{await db.close();}
});
