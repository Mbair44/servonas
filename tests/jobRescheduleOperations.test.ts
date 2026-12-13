import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("rescheduling a job keeps its agreed price while atomically moving linked rental reservations",async()=>{
 const sql=await readFile(new URL("../supabase/migrations/20261203000200_safe_rental_reschedule_keep_pricing.sql",import.meta.url),"utf8");
 assert.match(sql,/create trigger reschedule_linked_booking_operations/);
 assert.match(sql,/before update of starts_at,ends_at on public\.jobs/);
 assert.match(sql,/booking_inventory_reservations set rental_starts_at=new\.starts_at,rental_ends_at=new\.ends_at/);
 assert.match(sql,/r\.booking_id<>v_booking\.id/);
 assert.match(sql,/pg_advisory_xact_lock/);
 assert.match(sql,/reminder_sms_sent_at=null/);
 assert.match(sql,/template_key='reminder'/);
 assert.match(sql,/balance_charge_scheduled_for=case/);
 assert.match(sql,/rental_rescheduled_keep_existing_pricing/);
});

test("rescheduling suppresses unsent Smart Upsell SMS and allows a new dated offer",async()=>{
 const [sql,scheduler]=await Promise.all([
  readFile(new URL("../supabase/migrations/20261203000200_safe_rental_reschedule_keep_pricing.sql",import.meta.url),"utf8"),
  readFile(new URL("../lib/smartUpsellSms.ts",import.meta.url),"utf8"),
 ]);
 assert.match(sql,/smart_upsell_sms_deliveries/);
 assert.match(sql,/status='skipped'/);
 assert.match(sql,/o\.status='pending'/);
 assert.match(sql,/status='canceled'/);
 assert.match(scheduler,/requestKey:`smart-upsell:\$\{booking\.id\}:\$\{booking\.rental_starts_at\}`/);
});

test("job editor defaults a price-changing reschedule to preserving the agreed price",async()=>{
 const [form,action]=await Promise.all([
  readFile(new URL("../components/JobForm.tsx",import.meta.url),"utf8"),
  readFile(new URL("../app/app/[businessSlug]/jobs/actions.ts",import.meta.url),"utf8"),
 ]);
 assert.match(form,/Keep existing pricing \(selected\)/);
 assert.match(form,/This save will not change financial records/);
 assert.doesNotMatch(form,/Price-changing rental date updates are unavailable/);
 assert.doesNotMatch(action,/A confirmed pricing amendment is required/);
});
