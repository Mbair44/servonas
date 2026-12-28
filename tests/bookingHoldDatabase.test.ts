import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";

test("hold extension and expired revival preserve tokens and reject paid bookings",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create table bookings(id uuid primary key,business_id uuid,job_id uuid,status text,amount_paid_cents int,deposit_cents int,
    payment_reconciliation_status text,rental_ends_at timestamptz,payment_request_expires_at timestamptz,payment_request_never_expires boolean);
   create table payments(business_id uuid,booking_id uuid,job_id uuid,status text);
   create table completed_job_payment_operations(business_id uuid,job_id uuid,status text);
   create table booking_manage_tokens(booking_id uuid,business_id uuid,token_hash text,expires_at timestamptz,revoked_at timestamptz);
   create table booking_change_audit(booking_id uuid,business_id uuid,change_source text,change_type text,new_values jsonb);
   create function lock_booking_financial_operations(uuid,uuid) returns void language sql as 'select';
   create function revive_expired_assisted_booking(uuid,uuid,uuid) returns boolean language plpgsql as $$
    begin update bookings set status='pending_payment' where business_id=$1 and job_id=$2 and status='expired';return found;end $$;
   insert into bookings values(md5('b')::uuid,md5('t')::uuid,md5('j')::uuid,'pending_payment',0,7000,'clear',now()+interval '5 days',now()+interval '1 hour',false);
   insert into booking_manage_tokens values(md5('b')::uuid,md5('t')::uuid,'original',now()+interval '1 hour',null),
    (md5('b')::uuid,md5('t')::uuid,'revoked',now(),now());
  `);
  await db.exec(readFileSync("supabase/migrations/20261228182358_extend_assisted_booking_hold.sql","utf8"));
  const sql="select extend_assisted_booking_hold(md5('t')::uuid,md5('j')::uuid,md5('actor')::uuid,now()+interval '2 days')";
  await db.query(sql);
  const tokens=await db.query<{token_hash:string;active:boolean}>("select token_hash,revoked_at is null and expires_at>now()+interval '1 day' as active from booking_manage_tokens order by token_hash");
  assert.deepEqual(tokens.rows,[{token_hash:"original",active:true},{token_hash:"revoked",active:false}]);
  await db.exec("update bookings set status='expired'");
  await db.query(sql);
  assert.equal((await db.query<{status:string}>("select status from bookings")).rows[0].status,"pending_payment");
  await db.exec("insert into payments values(md5('t')::uuid,md5('b')::uuid,md5('j')::uuid,'succeeded')");
  await assert.rejects(db.query(sql),/payment is in progress or requires review/);
  assert.equal((await db.query<{n:number}>("select count(*)::int n from bookings")).rows[0].n,1);
 }finally{await db.close();}
});
