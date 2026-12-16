import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

const business="39000000-0000-4000-8000-000000000001";
const booking="39000000-0000-4000-8000-000000000002";
const amendment="39000000-0000-4000-8000-000000000003";
const revision="39000000-0000-4000-8000-000000000004";
const sql=async(db:PGlite,statement:string)=>db.exec(statement);

test("isolated PostgreSQL unpaid setup commit enforces stale, payment, invoice and duplicate boundaries",async()=>{
 const db=new PGlite();
 try{
  await sql(db,`
   create role anon; create role authenticated; create role service_role;
   create schema auth;
   create function auth.role() returns text language sql as $$select 'service_role'::text$$;
   create function auth.uid() returns uuid language sql as $$select null::uuid$$;
   create table public.bookings(id uuid primary key,business_id uuid,status text,amount_paid_cents bigint,refunded_cents bigint,job_id uuid,updated_at timestamptz,total_cents bigint,subtotal_cents bigint,discount_cents bigint,tax_cents bigint,delivery_fee_cents bigint,balance_due_cents bigint,tax_snapshot jsonb,discount_snapshot jsonb);
   create table public.booking_amendments(id uuid primary key);
   create table public.booking_amendment_revisions(id uuid primary key,business_id uuid,amendment_id uuid,booking_id uuid,status text,base_booking_revision text,preview_expires_at timestamptz,acceptance_expires_at timestamptz);
   create table public.booking_amendment_financial_snapshots(business_id uuid,booking_id uuid,revision_id uuid,original_financial_snapshot jsonb,proposed_financial_snapshot jsonb,tax_snapshot jsonb);
   create table public.booking_amendment_acceptances(business_id uuid,revision_id uuid,expires_at timestamptz,invalidated_at timestamptz);
   create table public.booking_amendment_financial_adjustments(id uuid,business_id uuid,revision_id uuid,discount_adjustment_cents bigint,invoice_id uuid);
   create table public.booking_amendment_transition_context(transaction_id bigint,revision_id uuid,from_status text,to_status text);
   create table public.booking_amendment_revision_events(business_id uuid,revision_id uuid,amendment_id uuid,booking_id uuid,from_status text,to_status text,actor_user_id uuid);
   create table public.payments(business_id uuid,booking_id uuid,job_id uuid,status text);
   create table public.invoices(id uuid primary key,business_id uuid,job_id uuid,is_deleted boolean,status text,amount_paid_cents bigint,amount_refunded_cents bigint,subtotal_cents bigint,discount_total_cents bigint,tax_total_cents bigint,fee_total_cents bigint,grand_total_cents bigint,balance_due_cents bigint,taxable_subtotal_cents bigint,discount_snapshot jsonb,updated_at timestamptz);
   create table public.invoice_line_items(id uuid default gen_random_uuid(),business_id uuid,invoice_id uuid,name_snapshot text,description_snapshot text,quantity numeric,unit_type_snapshot text,unit_price_cents bigint,discount_type text,discount_value bigint,line_discount_cents bigint,is_taxable boolean,tax_rate_basis_points integer,line_subtotal_cents bigint,taxable_amount_cents bigint,tax_amount_cents bigint,line_total_cents bigint,tax_code_snapshot text,tax_provider_metadata jsonb,external_tax_calculation_id text,sort_order integer);
   create table public.invoice_fees(business_id uuid,invoice_id uuid,amount_cents bigint);
   create table public.invoice_events(business_id uuid,invoice_id uuid,event_type text,metadata jsonb);
   create table public.inventory_items(id uuid,business_id uuid,name text);
   create function public.lock_booking_financial_operations(uuid,uuid) returns void language plpgsql as $$begin null; end$$;
   create function public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid) returns jsonb language plpgsql as $$
   begin
    perform set_config('servonas.amendment_commit_derived','true',true);
    update public.bookings set subtotal_cents=12600,total_cents=11500,discount_cents=1100,balance_due_cents=11500,tax_snapshot=(select tax_snapshot from public.booking_amendment_financial_snapshots where revision_id=$3),updated_at=now() where id=$4 and business_id=$1;
    insert into public.booking_amendment_financial_adjustments values('39000000-0000-4000-8000-000000000005',$1,$3,0,null);
    update public.booking_amendment_revisions set status='committed' where id=$3;
    return jsonb_build_object('committed',true);
   end$$;
  `);
  const migration=await readFile(new URL("../supabase/migrations/20261215000600_jira39_unpaid_setup_commit.sql",import.meta.url),"utf8");
  await sql(db,migration);
  await sql(db,`create trigger bookings_preserve_tax_snapshot before update of tax_snapshot on public.bookings for each row execute function public.protect_booking_tax_snapshot()`);
  await sql(db,`
   insert into public.bookings values('${booking}','${business}','pending_payment',0,0,null,'2026-12-15 20:00:00+00',10000,11000,1000,0,0,10000,'{"version":1}',null);
   insert into public.booking_amendment_revisions values('${revision}','${business}','${amendment}','${booking}','awaiting_acceptance','2026-12-15 20:00:00+00',now()+interval '1 hour',now()+interval '1 hour');
   insert into public.booking_amendment_acceptances values('${business}','${revision}',now()+interval '1 hour',null);
   insert into public.booking_amendment_financial_snapshots values('${business}','${booking}','${revision}',
    '{"total_cents":10000,"discount_cents":1000,"tax_cents":0}',
    '{"total_cents":11500,"discount_cents":1100}',
    '{"version":2,"lines":[]}');
  `);
  const call=`select public.commit_ticket39_unpaid_setup_amendment('${business}','${amendment}','${revision}','${booking}') as result`;
  const first=await db.query<{result:{committed:boolean}}>(call);
  assert.equal(first.rows[0].result.committed,true);
  const adjustment=await db.query<{discount_adjustment_cents:number}>(`select discount_adjustment_cents from public.booking_amendment_financial_adjustments where revision_id='${revision}'`);
  assert.equal(adjustment.rows[0].discount_adjustment_cents,100);
  const snapshot=await db.query<{tax_snapshot:{version:number}}>(`select tax_snapshot from public.bookings where id='${booking}'`);
  assert.equal(snapshot.rows[0].tax_snapshot.version,2);
  await assert.rejects(db.query(`update public.bookings set tax_snapshot='{"version":3}' where id='${booking}'`),/Booked tax snapshots cannot be replaced/);
  const retry=await db.query<{result:{idempotent:boolean}}>(call);
  assert.equal(retry.rows[0].result.idempotent,true);
  const count=await db.query<{count:number}>(`select count(*)::int as count from public.booking_amendment_financial_adjustments`);
  assert.equal(count.rows[0].count,1);
  for(const [mutation,pattern] of [
   [`update public.bookings set amount_paid_cents=5000 where id='${booking}'`,`Only unpaid bookings`],
   [`update public.bookings set amount_paid_cents=10000 where id='${booking}'`,`Only unpaid bookings`],
   [`update public.bookings set job_id='39000000-0000-4000-8000-000000000006' where id='${booking}'; insert into public.invoices values('39000000-0000-4000-8000-000000000007','${business}','39000000-0000-4000-8000-000000000006',false,'sent',0,0,10000,1000,0,0,10000,10000,0,null,now())`,`Only an unpaid draft invoice`],
   [`update public.bookings set updated_at='2026-12-15 21:00:00+00' where id='${booking}'`,`stale or expired`],
   [`update public.booking_amendment_revisions set acceptance_expires_at=now()-interval '1 minute' where id='${revision}'`,`stale or expired`],
   [`update public.booking_amendment_acceptances set expires_at=now()-interval '1 minute' where revision_id='${revision}'`,`Valid customer acceptance`],
   [`update public.booking_amendment_financial_snapshots set tax_snapshot='{"version":1}' where revision_id='${revision}'`,`Versioned tax evidence`],
  ] as const){
   // A fresh revision is needed because a committed revision retries idempotently.
   await sql(db,`update public.booking_amendment_revisions set status='awaiting_acceptance',acceptance_expires_at=now()+interval '1 hour' where id='${revision}'; update public.booking_amendment_acceptances set expires_at=now()+interval '1 hour' where revision_id='${revision}'; delete from public.booking_amendment_financial_adjustments; delete from public.invoices; update public.booking_amendment_financial_snapshots set tax_snapshot='{"version":2,"lines":[]}' where revision_id='${revision}'; delete from public.bookings where id='${booking}'; insert into public.bookings values('${booking}','${business}','pending_payment',0,0,null,'2026-12-15 20:00:00+00',10000,11000,1000,0,0,10000,'{"version":1}',null); ${mutation}`);
   await assert.rejects(db.query(call),new RegExp(pattern));
  }
  const invoiceId="39000000-0000-4000-8000-000000000007",jobId="39000000-0000-4000-8000-000000000006",productId="39000000-0000-4000-8000-000000000008";
  await sql(db,`
   update public.booking_amendment_revisions set status='awaiting_acceptance',acceptance_expires_at=now()+interval '1 hour' where id='${revision}';
   update public.booking_amendment_acceptances set expires_at=now()+interval '1 hour' where revision_id='${revision}';
   delete from public.booking_amendment_financial_adjustments;
   delete from public.invoices;
   delete from public.bookings where id='${booking}';
   insert into public.bookings values('${booking}','${business}','pending_payment',0,0,'${jobId}','2026-12-15 20:00:00+00',10000,11000,1000,0,0,10000,
    '{"version":1,"settings":{"displayMode":"exclusive"},"lines":[{"id":"rental","amountCents":10000,"discountCents":1000,"taxCents":0}]}',null);
   update public.booking_amendment_financial_snapshots set proposed_financial_snapshot=
    '{"subtotal_cents":12600,"discount_cents":1100,"tax_cents":0,"total_cents":11500,"balance_due_cents":11500,"discount_snapshot":{"discountCents":1100}}',
    tax_snapshot='{"version":2,"settings":{"displayMode":"exclusive","manualTaxRateBasisPoints":0},"lines":[{"id":"rental","amountCents":10000,"discountCents":1000,"taxCents":0,"taxableBasisCents":0},{"id":"rental_setup_service:product:${productId}","amountCents":1500,"discountCents":100,"taxCents":0,"taxable":false,"taxableBasisCents":0}],"setupService":{"feeCents":1600,"invoiceLineAllocations":[{"productId":"${productId}","quantity":4,"unitRateCents":400,"grossCents":1600,"discountCents":100,"netCents":1500,"taxCents":0}]}}'
    where revision_id='${revision}';
   insert into public.inventory_items values('${productId}','${business}','Tables');
   insert into public.invoices values('${invoiceId}','${business}','${jobId}',false,'draft',0,0,11000,999,0,0,10000,10000,0,null,now());
   insert into public.invoice_line_items(business_id,invoice_id,name_snapshot,quantity,unit_type_snapshot,unit_price_cents,discount_type,discount_value,line_discount_cents,is_taxable,tax_rate_basis_points,line_subtotal_cents,taxable_amount_cents,tax_amount_cents,line_total_cents,tax_provider_metadata,sort_order)
    values('${business}','${invoiceId}','Accepted rentals',1,'rental',11000,'fixed',1000,1000,false,0,11000,0,0,10000,'{}',1);
  `);
  await assert.rejects(db.query(call),/Existing invoice totals differ/);
  const rolledBack=await db.query<{total_cents:number;status:string}>(`select b.total_cents,r.status from public.bookings b join public.booking_amendment_revisions r on r.booking_id=b.id where b.id='${booking}'`);
  assert.deepEqual(rolledBack.rows[0],{total_cents:10000,status:"awaiting_acceptance"});
  await assert.rejects(db.query(`select public.commit_ticket39_unpaid_setup_amendment('39000000-0000-4000-8000-000000000099','${amendment}','${revision}','${booking}')`),/Amendment identity mismatch/);
  await sql(db,`update public.invoices set discount_total_cents=1000 where id='${invoiceId}'`);
  await sql(db,`update public.booking_amendment_financial_snapshots set tax_snapshot=jsonb_set(tax_snapshot,'{setupService,feeCents}','1500'::jsonb) where revision_id='${revision}'`);
  await assert.rejects(db.query(call),/Proposed setup invoice allocations are incomplete/);
  const atomicRollback=await db.query<{total_cents:number;status:string;adjustments:number}>(`select b.total_cents,r.status,(select count(*)::int from public.booking_amendment_financial_adjustments) as adjustments from public.bookings b join public.booking_amendment_revisions r on r.booking_id=b.id where b.id='${booking}'`);
  assert.deepEqual(atomicRollback.rows[0],{total_cents:10000,status:"awaiting_acceptance",adjustments:0});
  await sql(db,`update public.booking_amendment_financial_snapshots set tax_snapshot=jsonb_set(tax_snapshot,'{setupService,feeCents}','1600'::jsonb) where revision_id='${revision}'`);
  const committed=await db.query<{result:{committed:boolean}}>(call);
  assert.equal(committed.rows[0].result.committed,true);
  const invoice=await db.query<{id:string;subtotal_cents:number;discount_total_cents:number;grand_total_cents:number;balance_due_cents:number}>(`select id,subtotal_cents,discount_total_cents,grand_total_cents,balance_due_cents from public.invoices where id='${invoiceId}'`);
  assert.deepEqual(invoice.rows[0],{id:invoiceId,subtotal_cents:12600,discount_total_cents:1100,grand_total_cents:11500,balance_due_cents:11500});
  const lines=await db.query<{name_snapshot:string;line_subtotal_cents:number;line_discount_cents:number;line_total_cents:number}>(`select name_snapshot,line_subtotal_cents,line_discount_cents,line_total_cents from public.invoice_line_items where invoice_id='${invoiceId}' order by sort_order`);
  assert.deepEqual(lines.rows,[{name_snapshot:"Accepted rentals",line_subtotal_cents:11000,line_discount_cents:1000,line_total_cents:10000},{name_snapshot:"Tables",line_subtotal_cents:1600,line_discount_cents:100,line_total_cents:1500}]);
  await db.query(call);
  const evidence=await db.query<{lines:number;events:number;adjustments:number}>(`select (select count(*)::int from public.invoice_line_items where invoice_id='${invoiceId}') as lines,(select count(*)::int from public.invoice_events where invoice_id='${invoiceId}') as events,(select count(*)::int from public.booking_amendment_financial_adjustments where invoice_id='${invoiceId}') as adjustments`);
  assert.deepEqual(evidence.rows[0],{lines:2,events:1,adjustments:1});
  const history=await db.query<{metadata:{original_lines:unknown[];revised_lines:unknown[]}}>(`select metadata from public.invoice_events where invoice_id='${invoiceId}'`);
  assert.equal(history.rows[0].metadata.original_lines.length,1);
  assert.equal(history.rows[0].metadata.revised_lines.length,2);
 }finally{await db.close();}
});
