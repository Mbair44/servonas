import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
test("pending fee ledger reconciles once with tenant and identity checks",async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create table public.payments(id uuid primary key,business_id uuid,provider text,payment_purpose text,
 provider_account_id text,provider_payment_intent_id text,provider_charge_id text,amount_cents bigint,status text,
 refunded_amount_cents bigint default 0,processing_fee_cents bigint not null default 0,
 platform_fee_cents bigint not null default 0,net_amount_cents bigint not null default 0,updated_at timestamptz default now());`);
 await db.exec(await readFile(new URL("../supabase/migrations/20261230211321_rental_deposit_pending_fees.sql",import.meta.url),"utf8"));
 const business="00000000-0000-0000-0000-000000000001",payment="00000000-0000-0000-0000-000000000002";
 await db.query("insert into payments(id,business_id,provider,payment_purpose,provider_account_id,provider_payment_intent_id,provider_charge_id,amount_cents,status,processing_fee_cents,platform_fee_cents,net_amount_cents) values ($1,$2,'stripe','deposit','acct','pi','ch',7000,'succeeded',null,null,null)",[payment,business]);
 assert.equal((await db.query<{fee_reconciliation_status:string}>("select fee_reconciliation_status from payments")).rows[0].fee_reconciliation_status,"pending");
 const sql="select reconcile_rental_deposit_fees($1,$2,$3,$4,$5,$6,$7,$8,$9) as result";
 await assert.rejects(db.query(sql,[business,payment,"other","pi","ch",7000,233,0,6767]));
 assert.equal((await db.query<{result:boolean}>(sql,[business,payment,"acct","pi","ch",7000,233,0,6767])).rows[0].result,true);
 assert.equal((await db.query<{result:boolean}>(sql,[business,payment,"acct","pi","ch",7000,233,0,6767])).rows[0].result,false);
 await assert.rejects(db.query(sql,[business,payment,"acct","pi","ch",7000,234,0,6766]));
 }finally{await db.close();}
});
