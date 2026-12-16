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
   create table public.bookings(id uuid primary key,business_id uuid,status text,amount_paid_cents bigint,refunded_cents bigint,job_id uuid,updated_at timestamptz,total_cents bigint,discount_cents bigint,tax_cents bigint,tax_snapshot jsonb,discount_snapshot jsonb);
   create table public.booking_amendments(id uuid primary key);
   create table public.booking_amendment_revisions(id uuid primary key,business_id uuid,amendment_id uuid,booking_id uuid,status text,base_booking_revision text,preview_expires_at timestamptz,acceptance_expires_at timestamptz);
   create table public.booking_amendment_financial_snapshots(business_id uuid,booking_id uuid,revision_id uuid,original_financial_snapshot jsonb,proposed_financial_snapshot jsonb,tax_snapshot jsonb);
   create table public.booking_amendment_acceptances(business_id uuid,revision_id uuid,expires_at timestamptz,invalidated_at timestamptz);
   create table public.booking_amendment_financial_adjustments(id uuid,business_id uuid,revision_id uuid,discount_adjustment_cents bigint);
   create table public.booking_amendment_transition_context(transaction_id bigint,revision_id uuid,from_status text,to_status text);
   create table public.booking_amendment_revision_events(business_id uuid,revision_id uuid,amendment_id uuid,booking_id uuid,from_status text,to_status text,actor_user_id uuid);
   create table public.payments(business_id uuid,booking_id uuid,job_id uuid,status text);
   create table public.invoices(business_id uuid,job_id uuid,is_deleted boolean,status text);
   create function public.lock_booking_financial_operations(uuid,uuid) returns void language plpgsql as $$begin null; end$$;
   create function public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid) returns jsonb language plpgsql as $$
   begin
    perform set_config('servonas.amendment_commit_derived','true',true);
    update public.bookings set total_cents=11500,discount_cents=1100,tax_snapshot=(select tax_snapshot from public.booking_amendment_financial_snapshots where revision_id=$3),updated_at=now() where id=$4 and business_id=$1;
    insert into public.booking_amendment_financial_adjustments values('39000000-0000-4000-8000-000000000005',$1,$3,0);
    update public.booking_amendment_revisions set status='committed' where id=$3;
    return jsonb_build_object('committed',true);
   end$$;
  `);
  const migration=await readFile(new URL("../supabase/migrations/20261215000600_jira39_unpaid_setup_commit.sql",import.meta.url),"utf8");
  await sql(db,migration);
  await sql(db,`create trigger bookings_preserve_tax_snapshot before update of tax_snapshot on public.bookings for each row execute function public.protect_booking_tax_snapshot()`);
  await sql(db,`
   insert into public.bookings values('${booking}','${business}','pending_payment',0,0,null,'2026-12-15 20:00:00+00',10000,1000,0,'{"version":1}',null);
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
   [`update public.bookings set job_id='39000000-0000-4000-8000-000000000006' where id='${booking}'; insert into public.invoices values('${business}','39000000-0000-4000-8000-000000000006',false,'draft')`,`An existing invoice`],
   [`update public.bookings set updated_at='2026-12-15 21:00:00+00' where id='${booking}'`,`stale or expired`],
   [`update public.booking_amendment_revisions set acceptance_expires_at=now()-interval '1 minute' where id='${revision}'`,`stale or expired`],
   [`update public.booking_amendment_acceptances set expires_at=now()-interval '1 minute' where revision_id='${revision}'`,`Valid customer acceptance`],
   [`update public.booking_amendment_financial_snapshots set tax_snapshot='{"version":1}' where revision_id='${revision}'`,`Versioned tax evidence`],
  ] as const){
   // A fresh revision is needed because a committed revision retries idempotently.
   await sql(db,`update public.booking_amendment_revisions set status='awaiting_acceptance',acceptance_expires_at=now()+interval '1 hour' where id='${revision}'; update public.booking_amendment_acceptances set expires_at=now()+interval '1 hour' where revision_id='${revision}'; delete from public.booking_amendment_financial_adjustments; delete from public.invoices; update public.booking_amendment_financial_snapshots set tax_snapshot='{"version":2,"lines":[]}' where revision_id='${revision}'; delete from public.bookings where id='${booking}'; insert into public.bookings values('${booking}','${business}','pending_payment',0,0,null,'2026-12-15 20:00:00+00',10000,1000,0,'{"version":1}',null); ${mutation}`);
   await assert.rejects(db.query(call),new RegExp(pattern));
  }
 }finally{await db.close();}
});
