import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {processReviewedRefund} from "../lib/financial/reviewedRefundWorker";
import {refundableCents,parseRefundReviewForm} from "../lib/financial/refundReview";

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
test("refund form validates cents, reason and confirmation",()=>{
 assert.equal(refundableCents(1000,200,300),500);
 assert.equal(refundableCents(1000,800,300),0);
 const f=new FormData();
 for(const [k,v] of Object.entries({paymentId:id(3),key:id(4),amountCents:"500",nonTaxCents:"500",reason:"Customer request",confirm:"yes",lines:"[]"}))f.set(k,v);
 assert.equal(parseRefundReviewForm(f).amountCents,500);
 f.set("amountCents","1.5");assert.throws(()=>parseRefundReviewForm(f));
 f.set("amountCents","500");f.delete("confirm");assert.throws(()=>parseRefundReviewForm(f));
});

test("refund review reserves, approves and reconciles with #8 and #39 boundaries",async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.role() returns text language sql as $$select current_setting('test.role',true)$$;
 create function public.has_business_role(uuid,text[]) returns boolean language sql as $$select $1='${id(1)}'::uuid and current_setting('test.allowed',true)='yes'$$;
 create table businesses(id uuid primary key);
 create table bookings(id uuid primary key,business_id uuid,job_id uuid,created_at timestamptz default now(),
 tax_snapshot jsonb,tax_cents bigint,total_cents bigint,amount_paid_cents bigint,refunded_cents bigint,balance_due_cents bigint);
 create table payments(id uuid primary key,business_id uuid,booking_id uuid,job_id uuid,invoice_id uuid,provider text,
 provider_account_id text,provider_payment_intent_id text,status text,amount_cents bigint,refunded_amount_cents bigint,unique(business_id,id));
 create table payment_refunds(id uuid primary key default gen_random_uuid(),business_id uuid,payment_id uuid,
 provider_refund_id text,idempotency_key text,amount_cents bigint,status text,refund_method text,reason text,
 requested_by uuid,internal_notes text,completed_at timestamptz,failed_at timestamptz,failure_message text,unique(business_id,id));
 create table business_payment_accounts(business_id uuid,provider text,provider_account_id text);
 create table booking_amendment_refund_intents(id uuid primary key,business_id uuid,booking_id uuid,payment_id uuid,
 allocation_cents bigint,provider text,provider_idempotency_key text,status text,provider_refund_id text,failure_reason text,updated_at timestamptz,unique(business_id,id));
 create table booking_amendment_revisions(id uuid primary key,business_id uuid,booking_id uuid,amendment_id uuid,status text);
 create table booking_amendment_financial_adjustments(business_id uuid,revision_id uuid,tax_adjustment_cents bigint);
 create table booking_amendment_financial_snapshots(business_id uuid,revision_id uuid,tax_snapshot jsonb);
 create table booking_amendments(id uuid primary key,business_id uuid,stripe_payment_intent_id text);
 create function public.lock_booking_financial_operations(uuid,uuid) returns void language plpgsql as $$
 begin perform 1 from bookings where business_id=$1 and id=$2 for update; if not found then raise exception 'missing booking'; end if; end$$;
 create function public.reconcile_invoice_refund(uuid,uuid,text,text,text,timestamptz) returns void language plpgsql as $$begin raise exception 'not used'; end$$;
 select set_config('test.uid','${id(9)}',false),set_config('test.role','authenticated',false),set_config('test.allowed','yes',false);
 `);
 await db.exec(await readFile(new URL("../supabase/migrations/20261216000100_jira8_forward_tax_lifecycle.sql",import.meta.url),"utf8"));
 await db.exec(await readFile(new URL("../supabase/migrations/20261216130000_jira116_refund_review.sql",import.meta.url),"utf8"));
 await db.exec("create trigger payment_refunds_limit before insert or update on payment_refunds for each row execute function enforce_refund_limit()");
 await db.exec(`
 insert into auth.users values('${id(9)}');
 insert into businesses values('${id(1)}');
 insert into business_payment_accounts values('${id(1)}','stripe','acct_1');
 insert into bookings(id,business_id,total_cents,amount_paid_cents,refunded_cents,balance_due_cents,tax_cents)
 values('${id(2)}','${id(1)}',1083,1083,0,0,83);
 insert into payments values('${id(3)}','${id(1)}','${id(2)}',null,null,'stripe','acct_1','pi_1','succeeded',1083,0);
 `);
 // Explicitly seed the original #8 evidence; it can still be pending.
 const job=await db.query<{id:string}>(`insert into stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,calculation_id,reference,payload,status)
 values($1,$2,'acct_1','booking',$2,'calc_1','booking_1',$3,'pending') returning id`,[id(1),id(2),{displayMode:"exclusive",lines:[{reference:"rent",amountCents:1000,taxCents:83}]}]);
 const j=job.rows[0].id,lines=[{reference:"rent",amountCents:500,taxCents:42}];
 const request=(key:string,amount=542,allocation=lines)=>db.query<{id:string}>("select request_refund_review($1,$2,$3,'Customer request',$4,true,$5,$6,0) id",[id(1),id(3),amount,key,j,allocation]);
 await db.exec("select set_config('test.allowed','no',false)");
 await assert.rejects(request(id(4)),/Owner or admin/);
 await db.exec("select set_config('test.allowed','yes',false)");
 const r=(await request(id(4))).rows[0].id;
 assert.equal((await request(id(4))).rows[0].id,r);
 await assert.rejects(request(id(4),543),/different values/);
 await assert.rejects(request(id(5),500),/Tax line already allocated/);
 await assert.rejects(db.query("select approve_refund_review($1,$2,false)",[id(1),r]),/Confirmation/);
 await db.query("select approve_refund_review($1,$2,true)",[id(1),r]);
 assert.equal((await db.query("select * from claim_reviewed_refund($1,$2)",[id(1),r]).catch(()=>({rows:[]}))).rows.length,0);
 const refund=(await db.query<{refund_id:string}>("select refund_id from refund_review_requests where id=$1",[r])).rows[0].refund_id;
 await assert.rejects(db.query("select reconcile_reviewed_booking_refund($1,$2,'acct_wrong','re_1','succeeded',null)",[id(1),refund]),/Service role/);
 await db.exec("select set_config('test.role','service_role',false)");
 assert.equal((await db.query("select * from claim_reviewed_refund($1,$2)",[id(1),r])).rows.length,0);
 await db.query("select prepare_reviewed_refund($1,$2)",[id(1),r]);
 const claims=await db.query<{lease:string}>("select * from claim_reviewed_refund($1,$2)",[id(1),r]);
 assert.equal(claims.rows.length,1);
 assert.equal((await db.query("select * from claim_reviewed_refund($1,$2)",[id(1),r])).rows.length,0);
 await db.query("select release_reviewed_refund_retry($1,$2,$3)",[id(1),r,claims.rows[0].lease]);
 await assert.rejects(db.query("select reconcile_reviewed_booking_refund($1,$2,'acct_wrong','re_1','succeeded',null)",[id(1),refund]),/identity mismatch/);
 await db.query("select reconcile_reviewed_booking_refund($1,$2,'acct_1','re_1','succeeded',null)",[id(1),refund]);
 await db.query("select reconcile_reviewed_booking_refund($1,$2,'acct_1','re_1','succeeded',null)",[id(1),refund]);
 assert.equal(Number((await db.query<{refunded_cents:number}>("select refunded_cents from bookings")).rows[0].refunded_cents),542);
 await assert.rejects(db.query("select allocate_forward_tax_refund($1,$2,$3,0,$4)",[id(1),refund,lines,j]),/not posted/);
 await db.query("update stripe_tax_lifecycle_jobs set status='posted',stripe_transaction_id='tax_1' where id=$1",[j]);
 await db.query("select allocate_forward_tax_refund($1,$2,$3,0,$4)",[id(1),refund,lines,j]);
 await db.query("select allocate_forward_tax_refund($1,$2,$3,0,$4)",[id(1),refund,lines,j]);
 assert.equal((await db.query<{status:string}>("select status from stripe_tax_lifecycle_jobs where kind='refund'")).rows[0].status,"pending");
 // After recognition, the remaining nonzero tax is allocated to the posted original.
 await db.exec("select set_config('test.role','authenticated',false)");
 const recognizedLines=[{reference:"rent",amountCents:500,taxCents:41}];
 const recognized=(await db.query<{id:string}>("select request_refund_review($1,$2,541,'Remaining refund',$3,true,$4,$5,0) id",
  [id(1),id(3),id(17),j,recognizedLines])).rows[0].id;
 assert.ok(recognized);
 await db.query("select withdraw_refund_review($1,$2,true)",[id(1),recognized]);
 await db.exec("select set_config('test.role','service_role',false)");

 await db.exec(`insert into bookings(id,business_id,total_cents,amount_paid_cents,refunded_cents,balance_due_cents,tax_cents)
 values('${id(10)}','${id(1)}',1000,1000,0,0,0);
 insert into payments values('${id(11)}','${id(1)}','${id(10)}',null,null,'stripe','acct_1','pi_2','succeeded',1000,0);
 insert into booking_amendment_refund_intents(id,business_id,booking_id,payment_id,allocation_cents,provider,provider_idempotency_key,status)
 values('${id(12)}','${id(1)}','${id(10)}','${id(11)}',250,'stripe','amend_1','pending');`);
 const blocked=await db.query<{status:string}>("select * from claim_booking_amendment_refund_intent($1,$2)",[id(1),id(12)]);
 assert.equal(blocked.rows[0].status,"manual_review");
 await db.exec("select set_config('test.role','authenticated',false)");
 const linked=(await db.query<{id:string}>("select request_refund_review($1,$2,250,'Setup removal',$3,true,null,'[]',250,$4) id",[id(1),id(11),id(13),id(12)])).rows[0].id;
 await assert.rejects(db.query("update payment_refunds set status='succeeded',completed_at=now() where id=$1",[id(12)]),/service reconciliation/);
 await db.query("select withdraw_refund_review($1,$2,true)",[id(1),linked]);
 assert.equal((await db.query<{status:string}>("select status from payment_refunds where id=$1",[id(12)])).rows[0].status,"canceled");
 // A deposit can be refunded before #8 recognizes the final payment.
 const evidence={version:1,recognition:"final_payment",connectedAccountId:"acct_1",calculationId:"calc_final",
  displayMode:"exclusive",taxCents:83,lines:[{reference:"rent",amountCents:1000,taxCents:83}]};
 await db.query("insert into bookings(id,business_id,total_cents,amount_paid_cents,refunded_cents,balance_due_cents,tax_cents,tax_snapshot) values($1,$2,1083,600,0,483,83,$3)",
  [id(14),id(1),{calculationId:"calc_final",taxLifecycle:evidence}]);
 await db.query("insert into payments values($1,$2,$3,null,null,'stripe','acct_1','pi_3','succeeded',600,0)",[id(15),id(1),id(14)]);
 const deferred=(await db.query<{id:string}>("select request_refund_review($1,$2,542,'Deposit refund',$3,true,null,$4,0) id",
  [id(1),id(15),id(16),lines])).rows[0].id;
 await db.query("select approve_refund_review($1,$2,true)",[id(1),deferred]);
 const deferredRefund=(await db.query<{refund_id:string}>("select refund_id from refund_review_requests where id=$1",[deferred])).rows[0].refund_id;
 await db.exec("select set_config('test.role','service_role',false)");
 await db.query("select reconcile_reviewed_booking_refund($1,$2,'acct_1','re_3','succeeded',null)",[id(1),deferredRefund]);
 assert.equal((await db.query("select * from stripe_tax_lifecycle_jobs where source_id=$1",[deferredRefund])).rows.length,0);
 await db.query(`insert into stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,calculation_id,reference,payload,status)
 values($1,$2,'acct_1','booking',$2,'calc_final','booking_final',$3,'pending')`,[id(1),id(14),evidence]);
 const bound=await db.query<{original_tax_job_id:string}>("select original_tax_job_id from refund_review_requests where id=$1",[deferred]);
 assert.ok(bound.rows[0].original_tax_job_id);
 assert.equal((await db.query("select * from stripe_tax_lifecycle_jobs where source_id=$1 and kind='refund'",[deferredRefund])).rows.length,1);


 }finally{await db.close();}
});

test("reviewed provider worker is disabled without touching its dependencies",async()=>{
 const deps={db:{rpc:()=>{throw Error("unexpected RPC");}},providerFactory:()=>{throw Error("unexpected provider");}};
 assert.deepEqual(await processReviewedRefund(deps as any,{businessId:id(1),requestId:id(2)}),{status:"disabled"});
});
