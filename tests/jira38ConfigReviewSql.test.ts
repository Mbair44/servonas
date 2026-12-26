import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
const tenant="cb25acc0-3623-4c06-9041-89a88f4ad6ed",rule="27559910-5244-4c19-ba17-43e1ffb800a9";
test("review SQL checks preconditions, postconditions and rolls back in disposable PostgreSQL",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create table booking_settings(business_id uuid,public_slug text);
   create table rental_delivery_rules(id uuid primary key,business_id uuid,active boolean,
   minimum_rental_subtotal_cents bigint,categories text[],delivery_fee_override_cents bigint,
   zone_overrides jsonb,updated_at timestamptz);
   insert into booking_settings values('${tenant}','copper-state-bounce');
   insert into rental_delivery_rules values('${rule}','${tenant}',true,4000,array['Tables & Chairs'],0,
    '{"20":2500,"30":5000,"40":10000,"50":15000,"75":20000}',now());`);
  const sql=await readFile(new URL("../docs/jira38/csb-general-override-review-only.sql",import.meta.url),"utf8");
  const before=(await db.query("select * from rental_delivery_rules")).rows;
  const results=await db.exec(sql);
  assert.ok(results.some(result=>result.rows.some((row:any)=>row.delivery_fee_override_cents===null)));
  assert.deepEqual((await db.query("select * from rental_delivery_rules")).rows,before);
  await db.exec(`create function corrupt_rule() returns trigger language plpgsql as $$begin
   new.minimum_rental_subtotal_cents:=1; return new; end$$;
   create trigger corrupt before update on rental_delivery_rules for each row execute function corrupt_rule();`);
  await assert.rejects(db.exec(sql),/Post-update rule differs/);
  await db.exec("rollback");
  assert.deepEqual((await db.query("select * from rental_delivery_rules")).rows,before);
  await db.exec("drop trigger corrupt on rental_delivery_rules; update rental_delivery_rules set delivery_fee_override_cents=100");
  await assert.rejects(db.exec(sql),/Rule values changed/);
  await db.exec("rollback");
 }finally{await db.close();}
});
