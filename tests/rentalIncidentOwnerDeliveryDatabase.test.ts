import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
test("owner incident delivery deduplicates and leases by tenant",async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table businesses(id uuid primary key);
 create table business_notifications(id uuid primary key,business_id uuid,type text,status text);`);
 await db.exec(await readFile(new URL("../supabase/migrations/20261230000101_rental_incident_owner_delivery.sql",import.meta.url),"utf8"));
 await db.exec(`insert into businesses values ('00000000-0000-0000-0000-000000000001');
 insert into business_notifications values ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','paid_booking_recovery_required','unread');
 update business_notifications set type='paid_booking_recovery_required';`);
 assert.equal((await db.query("select * from rental_incident_owner_deliveries")).rows.length,2);
 assert.equal((await db.query("select * from claim_rental_incident_owner_deliveries(10)")).rows.length,2);
 assert.equal((await db.query("select * from claim_rental_incident_owner_deliveries(10)")).rows.length,0);
 }finally{await db.close();}
});
