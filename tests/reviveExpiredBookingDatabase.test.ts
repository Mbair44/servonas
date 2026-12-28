import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";

test("revival restores the same link and rejects conflicting inventory",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create table bookings(id uuid primary key,business_id uuid,job_id uuid,status text,payment_request_expires_at timestamptz,payment_request_never_expires boolean,amount_paid_cents int,deposit_cents int,rental_ends_at timestamptz);
   create table jobs(id uuid,business_id uuid,is_deleted boolean,status text);
   create table booking_bundle_selections(booking_id uuid,business_id uuid,bundle_snapshot jsonb);
   create table completed_job_payment_operations(business_id uuid,job_id uuid,status text);
   create table payments(booking_id uuid,business_id uuid,status text);
   create table booking_manage_tokens(id int,booking_id uuid,business_id uuid,token_hash text,expires_at timestamptz,revoked_at timestamptz);
   create table booking_items(id uuid,booking_id uuid,status text);
   create table booking_inventory_reservations(business_id uuid,booking_id uuid,booking_item_id uuid,resource_inventory_item_id uuid,quantity int,rental_starts_at timestamptz,rental_ends_at timestamptz);
   create table booking_settings(business_id uuid,buffer_minutes int,timezone text);
   create table inventory_items(id uuid,business_id uuid,active boolean,stock_quantity int);
   create table blocked_dates(inventory_item_id uuid,blocked_date date);
   create table discount_redemptions(id uuid,booking_id uuid,business_id uuid,status text,discount_id uuid,customer_id uuid,amount_discounted_cents int,redeemed_at timestamptz);
   create function reserve_discount_redemption(uuid,uuid,uuid,uuid,int) returns uuid language sql as 'select null::uuid';
   create table booking_change_audit(booking_id uuid,business_id uuid,change_source text,change_type text,new_values jsonb);
  `);
  await db.exec(readFileSync(new URL("../supabase/migrations/20261228052316_revive_expired_assisted_booking.sql",import.meta.url),"utf8"));
  await db.exec(`
   insert into jobs values(md5('job')::uuid,md5('business')::uuid,false,'pending');
   insert into bookings values(md5('booking')::uuid,md5('business')::uuid,md5('job')::uuid,'expired',now()-interval '1 day',false,0,1000,now()+interval '5 days');
   insert into booking_manage_tokens values(1,md5('booking')::uuid,md5('business')::uuid,'original',now()-interval '1 day',null),(2,md5('booking')::uuid,md5('business')::uuid,'revoked',now()-interval '1 day',now());
   insert into booking_items values(md5('item')::uuid,md5('booking')::uuid,'expired');
   insert into inventory_items values(md5('resource')::uuid,md5('business')::uuid,true,1);
   insert into booking_settings values(md5('business')::uuid,60,'UTC');
   insert into booking_inventory_reservations values(md5('business')::uuid,md5('booking')::uuid,md5('item')::uuid,md5('resource')::uuid,1,now()+interval '4 days',now()+interval '5 days');
  `);
  const revive="select revive_expired_assisted_booking(md5('business')::uuid,md5('job')::uuid,md5('actor')::uuid)";
  await db.exec(`insert into bookings values(md5('other')::uuid,md5('business')::uuid,md5('otherjob')::uuid,'confirmed',null,false,1000,1000,now()+interval '5 days');
   insert into booking_inventory_reservations values(md5('business')::uuid,md5('other')::uuid,md5('otheritem')::uuid,md5('resource')::uuid,1,now()+interval '4 days',now()+interval '5 days');`);
  await assert.rejects(db.query(revive),/no longer available/);
  await db.exec("delete from booking_inventory_reservations where booking_id=md5('other')::uuid");
  await db.query(revive);
  const booking=await db.query<{status:string;future:boolean}>("select status,payment_request_expires_at>now() as future from bookings where id=md5('booking')::uuid");
  assert.deepEqual(booking.rows,[{status:"pending_payment",future:true}]);
  const tokens=await db.query<{token_hash:string;active:boolean}>("select token_hash,revoked_at is null and expires_at>now() as active from booking_manage_tokens order by id");
  assert.deepEqual(tokens.rows,[{token_hash:"original",active:true},{token_hash:"revoked",active:false}]);
  await assert.rejects(db.query(revive),/not an expired/);
 }finally{await db.close();}
});
