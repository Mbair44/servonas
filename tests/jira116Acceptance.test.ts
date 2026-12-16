import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import InvoiceLoading from "../app/app/[businessSlug]/invoices/[invoiceId]/loading";
import RefundLoading from "../app/app/[businessSlug]/financials/refunds/[bookingId]/loading";
import {canVoidInvoicePayment,invoiceDisplayStatus} from "../lib/financial/invoiceDisplayStatus";
import {PGlite} from "@electric-sql/pglite";

test("loading renders no financial controls or partial ledger",()=>{
 for(const component of [InvoiceLoading,RefundLoading]){
  const html=renderToStaticMarkup(createElement(component));
  assert.match(html,/aria-busy="true"/);
  assert.doesNotMatch(html,/<(button|form|input|a)\\b/);
 }
});
test("invoice statuses and void eligibility agree with financial evidence",()=>{
 assert.equal(invoiceDisplayStatus("paid",67500,22500),"partially_refunded");
 assert.equal(invoiceDisplayStatus("paid",22500,22500),"refunded");
 assert.equal(invoiceDisplayStatus("paid",22500,0),"paid");
 const p={id:"p",invoice_id:"i",provider:"offline",status:"succeeded",refunded_amount_cents:0};
 assert.equal(canVoidInvoicePayment(p,"i",true,[]),true);
 assert.equal(canVoidInvoicePayment(p,"i",false,[]),false);
 assert.equal(canVoidInvoicePayment(p,"other",true,[]),false);
 assert.equal(canVoidInvoicePayment(p,"i",true,[{payment_id:"p",status:"pending"}]),false);
 assert.equal(canVoidInvoicePayment({...p,provider:"stripe"},"i",true,[]),false);
});
test("void database guard blocks unreconciled and unauthorized writes and updates booking for eligible voids",async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function has_business_role(uuid,text[]) returns boolean language sql as $$select current_setting('test.role',true)='owner'$$;
 create table invoices(id uuid,business_id uuid,job_id uuid,is_deleted boolean);
 create table bookings(id uuid,business_id uuid,job_id uuid,amount_paid_cents bigint,refunded_cents bigint,total_cents bigint,balance_due_cents bigint);
 create table payments(id uuid,business_id uuid,invoice_id uuid,provider text,status text,amount_cents bigint,refunded_amount_cents bigint);
 create table payment_refunds(business_id uuid,payment_id uuid,status text);
 create function assert_refund_payment_evidence(uuid,uuid) returns void language plpgsql as $$begin
  if current_setting('test.reconciled',true) is distinct from 'yes' then raise exception 'Unreconciled'; end if;
 end$$;
 `);
 await db.exec(await readFile(new URL("../supabase/migrations/20261216164615_jira116_void_evidence_guard.sql",import.meta.url),"utf8"));
 const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
 await db.exec(`insert into invoices values('${id(2)}','${id(1)}','${id(3)}',false);
 insert into bookings values('${id(4)}','${id(1)}','${id(3)}',10000,0,10000,0);
 insert into payments values('${id(5)}','${id(1)}','${id(2)}','offline','succeeded',10000,0);
 select set_config('test.uid','${id(6)}',false),set_config('test.role','staff',false),set_config('test.reconciled','yes',false);`);
 await assert.rejects(db.exec("update payments set status='void'"),/permission denied/);
 await db.exec("select set_config('test.role','owner',false),set_config('test.reconciled','no',false)");
 await assert.rejects(db.exec("update payments set status='void'"),/Unreconciled/);
 await db.exec("select set_config('test.reconciled','yes',false); insert into payment_refunds select business_id,id,'pending' from payments");
 await assert.rejects(db.exec("update payments set status='void'"),/unreserved/);
 await db.exec("delete from payment_refunds; update payments set status='void'");
 const result=await db.query<{amount_paid_cents:number;balance_due_cents:number}>("select amount_paid_cents,balance_due_cents from bookings");
 assert.deepEqual(result.rows[0],{amount_paid_cents:0,balance_due_cents:10000});
 }finally{await db.close();}
});
