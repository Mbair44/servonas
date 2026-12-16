import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {reconcileInvoiceRefundEvidence,type EvidencePayment,type EvidenceRefund} from "../lib/financial/invoiceRefundEvidence";
import {canManageFinancials} from "../lib/access";

const payment=(id:string,amount:number,over:Partial<EvidencePayment>={})=>({
 id,business_id:"business",booking_id:null,job_id:null,invoice_id:null,provider:"stripe",status:"succeeded",
 amount_cents:amount,refunded_amount_cents:0,currency:"USD",provider_account_id:"acct_1",
 provider_payment_intent_id:"pi_"+id,...over
}) as EvidencePayment;
const invoice=(gross:number,refund=0,total=gross)=>({id:"invoice",job_id:"job",amount_paid_cents:gross,amount_refunded_cents:refund,
 grand_total_cents:total,balance_due_cents:Math.max(0,total-gross+refund),currency:"USD"});
const booking=(gross:number,refund=0,total=gross)=>({id:"booking",job_id:"job",amount_paid_cents:gross,refunded_cents:refund,
 total_cents:total,balance_due_cents:Math.max(0,total-gross+refund)});
test("split booking and invoice payments reconcile",()=>{
 const rows=[payment("deposit",12250,{booking_id:"booking"}),payment("balance",12250,{invoice_id:"invoice",job_id:"job"})];
 assert.deepEqual(reconcileInvoiceRefundEvidence(invoice(24500),booking(24500),rows,[]),{gross:24500,refunded:0,net:24500,issues:[],reconciled:true});
 const bookingOnly=[payment("deposit",11250,{booking_id:"booking"}),payment("balance",11250,{booking_id:"booking",job_id:"job"})];
 assert.equal(reconcileInvoiceRefundEvidence(invoice(22500),booking(22500),bookingOnly,[]).net,22500);
});
test("historical refund and settlement expose aggregate mismatch and block requests",()=>{
 const rows=[payment("first",22500),payment("second",22500,{status:"refunded",refunded_amount_cents:22500}),
  payment("offline",22500,{provider:"offline",provider_payment_intent_id:null})];
 const refunds=[{payment_id:"second",amount_cents:22500,status:"succeeded"} as EvidenceRefund];
 const result=reconcileInvoiceRefundEvidence(invoice(90000,22500,45000),booking(45000),rows,refunds);
 assert.equal(result.net,45000);
 assert.equal(result.reconciled,false);
 assert.ok(result.issues.includes("Invoice totals disagree with the payment ledger."));
 assert.ok(result.issues.includes("Booking totals disagree with the payment ledger."));
 assert.equal(reconcileInvoiceRefundEvidence(invoice(24500),booking(24500),[payment("same",12250),payment("same",12250)],[]).reconciled,false);
});
test("staff cannot access financial actions",()=>{
 assert.equal(canManageFinancials("staff"),false);
 assert.equal(canManageFinancials("manager"),false);
 assert.equal(canManageFinancials("owner"),true);
 assert.equal(canManageFinancials("admin"),true);
});
test("database guard rejects mismatched historical evidence on review insert",async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create table invoices(id uuid primary key,business_id uuid,job_id uuid,is_deleted boolean,amount_paid_cents bigint,
 amount_refunded_cents bigint,grand_total_cents bigint,balance_due_cents bigint,currency text);
 create table bookings(id uuid primary key,business_id uuid,job_id uuid,amount_paid_cents bigint,refunded_cents bigint,total_cents bigint,balance_due_cents bigint);
 create table payments(id uuid primary key,business_id uuid,booking_id uuid,job_id uuid,invoice_id uuid,status text,provider text,
 amount_cents bigint,refunded_amount_cents bigint,currency text,provider_account_id text,provider_payment_intent_id text);
 create table business_payment_accounts(business_id uuid,provider text,provider_account_id text);
 create function create_invoice_refund_request(uuid,uuid,bigint,text,text,text,text,text) returns void language sql as $$select$$;
 create function reconcile_invoice_refund(uuid,uuid,text,text,text,timestamptz) returns void language sql as $$select$$;
 create table payment_refunds(business_id uuid,payment_id uuid,status text,amount_cents bigint);
 create table refund_review_requests(business_id uuid,payment_id uuid,status text,execution_state text);
 `);
 await db.exec(await readFile(new URL("../supabase/migrations/20261216162513_jira116_refund_evidence_guard.sql",import.meta.url),"utf8"));
 const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
 await db.exec(`
 insert into business_payment_accounts values('${id(1)}','stripe','acct_1');
 insert into invoices values('${id(2)}','${id(1)}','${id(3)}',false,24500,0,24500,0,'USD');
 insert into bookings values('${id(4)}','${id(1)}','${id(3)}',24500,0,24500,0);
 insert into payments values('${id(5)}','${id(1)}','${id(4)}',null,null,'succeeded','stripe',12250,0,'USD','acct_1','pi_1'),
 ('${id(6)}','${id(1)}',null,'${id(3)}','${id(2)}','succeeded','stripe',12250,0,'USD','acct_1','pi_2');
 insert into refund_review_requests values('${id(1)}','${id(5)}','review','disabled');
 update invoices set amount_paid_cents=30000;
 `);
 await assert.rejects(db.query("insert into refund_review_requests values($1,$2,'review','disabled')",[id(1),id(5)]),/Invoice totals require reconciliation/);
 await assert.rejects(db.query("select assert_refund_payment_evidence($1,$2)",[id(99),id(5)]),/Payment not found/);
 }finally{await db.close();}
});
