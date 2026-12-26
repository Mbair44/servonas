import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
const uid=(n:number)=>`00000000-0000-0000-0000-${String(n).padStart(12,"0")}`;

test("final payment recognition covers deposits, partials, offline, amendments and refunds",async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create table businesses(id uuid primary key);
 create table bookings(id uuid primary key,business_id uuid,job_id uuid,tax_snapshot jsonb,tax_cents bigint,
  total_cents bigint,amount_paid_cents bigint,balance_due_cents bigint,status text,created_at timestamptz default now());
 create table invoices(id uuid primary key,business_id uuid,job_id uuid);
 create table payments(id uuid primary key,business_id uuid,booking_id uuid,job_id uuid,invoice_id uuid,
  provider text,provider_account_id text,provider_payment_intent_id text,status text,amount_cents bigint,
  refunded_amount_cents bigint default 0,payment_method_type text);
 create table payment_refunds(id uuid primary key,business_id uuid,payment_id uuid,status text,amount_cents bigint);
 create table business_payment_accounts(business_id uuid,provider text,provider_account_id text);
 create table booking_amendment_revisions(id uuid primary key,business_id uuid,booking_id uuid,amendment_id uuid,status text);
 create table booking_amendment_financial_adjustments(business_id uuid,booking_id uuid,revision_id uuid,amendment_id uuid,tax_adjustment_cents bigint);
 create table booking_amendment_financial_snapshots(business_id uuid,revision_id uuid,tax_snapshot jsonb);
 create table booking_amendments(id uuid,business_id uuid,stripe_payment_intent_id text);
 `);
 for(const file of ["20261216000100_jira8_forward_tax_lifecycle.sql","20261216121628_jira8_final_payment_tax_recognition.sql"])
  await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
 const business=uid(1),account="acct_123";
 await db.query("insert into businesses values ($1)",[business]);
 await db.query("insert into business_payment_accounts values ($1,'stripe',$2)",[business,account]);
 const evidence=(n:number,recognition="final_payment")=>({version:1,recognition,startAt:"2020-01-01T00:00:00Z",connectedAccountId:account,calculationId:"taxcalc_"+n,displayMode:"exclusive",taxCents:83,lines:[{reference:"rent",amountCents:1000,taxCents:83}]});
 const booking=async(n:number,recognition="final_payment",date="2026-12-16")=>{
  await db.query("insert into bookings values ($1,$2,$3,$4,83,1083,0,1083,'confirmed',$5)",[uid(n),business,uid(n+100),{calculationId:"taxcalc_"+n,taxLifecycle:evidence(n,recognition)},date]);
 };
 const pay=async(n:number,b:number,amount:number,provider="stripe",method="card",jobOnly=false)=>{
  await db.query("insert into payments(id,business_id,booking_id,job_id,provider,provider_account_id,provider_payment_intent_id,status,amount_cents,payment_method_type) values ($1,$2,$3,$4,$5,$6,$7,'succeeded',$8,$9)",[uid(n),business,jobOnly?null:uid(b),jobOnly?uid(b+100):null,provider,provider==="stripe"?account:null,"pi_"+n,amount,method]);
 };
 const settle=async(b:number,paid:number,total=1083)=>db.query("update bookings set amount_paid_cents=$2,balance_due_cents=$3,total_cents=$4,status='paid' where id=$1",[uid(b),paid,Math.max(0,total-paid),total]);
 const count=async(b:number,kind="booking")=>(await db.query<{n:number}>("select count(*)::int n from stripe_tax_lifecycle_jobs where booking_id=$1 and kind=$2",[uid(b),kind])).rows[0].n;
 await booking(2);await pay(20,2,300);await settle(2,300);assert.equal(await count(2),0);
 await pay(21,2,400);await settle(2,700);assert.equal(await count(2),0);
 await pay(22,2,383);assert.equal(await count(2),0);await settle(2,1083);assert.equal(await count(2),1);
 await settle(2,1083);assert.equal(await count(2),1);
 await booking(3);await pay(30,3,1083);await settle(3,1083);assert.equal(await count(3),1);
 await booking(4);await pay(40,4,500,"offline","cash",true);await settle(4,500);assert.equal(await count(4),0);
 await pay(41,4,583,"offline","check",true);await settle(4,1083);assert.equal(await count(4),1);
 await db.query("insert into payment_refunds values ($1,$2,$3,'succeeded',100)",[uid(42),business,uid(40)]);
 assert.equal(await count(4,"refund"),1);
 await booking(5);await pay(50,5,1083,"offline","other");await settle(5,1083);assert.equal(await count(5),0);
 await booking(6,"first_successful_payment");await pay(60,6,1083);await settle(6,1083);assert.equal(await count(6),0);
 await booking(7,"final_payment","2019-01-01");await pay(70,7,1083);await settle(7,1083);assert.equal(await count(7),0);
 await booking(10);await settle(10,1083);assert.equal(await count(10),0);
 await pay(100,10,1083);assert.equal(await count(10),1);
 await booking(11);await db.query("insert into invoices values ($1,$2,$3)",[uid(110),business,uid(111)]);
 await db.query("insert into payments(id,business_id,invoice_id,provider,status,amount_cents,payment_method_type) values ($1,$2,$3,'offline','succeeded',1083,'cash')",[uid(111),business,uid(110)]);
 assert.equal(await count(11),0);await settle(11,1083);assert.equal(await count(11),1);
 await booking(12);
 await db.query("insert into payments(id,business_id,booking_id,provider,provider_account_id,status,amount_cents,payment_method_type) values ($1,$2,$3,'stripe','acct_wrong','succeeded',1083,'card')",[uid(120),business,uid(12)]);
 await settle(12,1083);assert.equal(await count(12),0);
 await booking(8);await pay(80,8,1083);await db.query("update payments set refunded_amount_cents=100,status='partially_refunded' where id=$1",[uid(80)]);await settle(8,1083);assert.equal(await count(8),0);
 await db.query("update stripe_tax_lifecycle_jobs set status='posted',stripe_transaction_id='tax_2' where booking_id=$1 and kind='booking'",[uid(2)]);
 // Replaying payment and booking updates after posting must retain the original tax transaction.
 await db.query("update payments set status='succeeded' where id=$1",[uid(22)]);
 await settle(2,1083);
 const posted=(await db.query<{status:string;stripe_transaction_id:string}>("select status,stripe_transaction_id from stripe_tax_lifecycle_jobs where booking_id=$1 and kind='booking'",[uid(2)])).rows;
 assert.deepEqual(posted,[{status:"posted",stripe_transaction_id:"tax_2"}]);
 await db.query("insert into payment_refunds values ($1,$2,$3,'succeeded',100)",[uid(90),business,uid(20)]);
 assert.equal(await count(2,"refund"),1);assert.equal(await count(2),1);
 await db.query("insert into payment_refunds values ($1,$2,$3,'pending',100)",[uid(91),business,uid(20)]);
 assert.equal(await count(2,"refund"),1);
 // Committed amendment increases the total. Its tax waits for the revised balance.
 const rev=uid(92),amend=uid(93);
 await db.query("insert into booking_amendments values ($1,$2,'pi_94')",[amend,business]);
 await db.query("insert into booking_amendment_revisions values ($1,$2,$3,$4,'ready_to_commit')",[rev,business,uid(2),amend]);
 await db.query("insert into booking_amendment_financial_adjustments values ($1,$2,$3,$4,10)",[business,uid(2),rev,amend]);
 const delta={...evidence(9),taxCents:10,lines:[{reference:"setup",amountCents:120,taxCents:10}]};
 await db.query("insert into booking_amendment_financial_snapshots values ($1,$2,$3)",[business,rev,{calculationId:"taxcalc_9",taxLifecycleAmendment:delta}]);
 await db.query("update bookings set total_cents=1213,balance_due_cents=130,tax_cents=93 where id=$1",[uid(2)]);
 await db.query("update booking_amendment_revisions set status='committed' where id=$1",[rev]);
 assert.equal(await count(2,"amendment"),0);
 await pay(94,2,130);await settle(2,1213,1213);assert.equal(await count(2,"amendment"),1);
 assert.equal((await db.query<{status:string}>("select status from stripe_tax_lifecycle_jobs where source_id=$1",[rev])).rows[0].status,"pending");
 await settle(2,1213,1213);assert.equal(await count(2,"amendment"),1);
 }finally{await db.close();}
});

test("forward migration refuses to reinterpret existing lifecycle jobs",async()=>{
 const db=new PGlite();
 try{
  await db.exec("create table stripe_tax_lifecycle_jobs(id integer); insert into stripe_tax_lifecycle_jobs values (1)");
  const sql=await readFile(new URL("../supabase/migrations/20261216121628_jira8_final_payment_tax_recognition.sql",import.meta.url),"utf8");
  await assert.rejects(()=>db.exec(sql),/Tax lifecycle jobs exist/);
 }finally{await db.close();}
});
