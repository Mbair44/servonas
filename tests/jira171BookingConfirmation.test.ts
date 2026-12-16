import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path: string) => readFile(new URL("../" + path, import.meta.url), "utf8");
const migration = "supabase/migrations/20261217000100_jira171_booking_confirmation_events.sql";

test("rental checkout and payment use the transactional confirmation boundary", async () => {
  const checkout = await read("app/api/checkout/route.ts");
  const webhook = await read("app/api/stripe/webhook/route.ts");
  assert.match(checkout, /register_booking_confirmation_origin/);
  assert.match(checkout, /confirm_legacy_rental_booking/);
  assert.match(webhook, /confirm_legacy_rental_booking/);
  assert.match(webhook, /payment_kind==="customer_balance"/);
});

test("mixed finalization uses the transactional wrapper on both payment paths", async () => {
  const finalization = await read("lib/mixedCheckoutFinalization.ts");
  const identity = await read("lib/mixedCheckoutIdentity.ts");
  assert.equal((finalization.match(/rpc\("finalize_mixed_checkout_with_confirmation_event"/g) ?? []).length, 2);
  assert.match(identity, /register_booking_confirmation_origin/);
});

test("manual booking origins preserve the authenticated creator", async () => {
  const web = await read("app/app/[businessSlug]/assisted-booking/actions.ts");
  const mobile = await read("app/api/v1/mobile/businesses/[businessId]/bookings/rental/route.ts");
  assert.match(web, /p_source:"manual",p_actor:user.id/);
  assert.match(mobile, /p_source:"manual",p_actor:context.user.id/);
});

test("service jobs use their own canonical identity and confirmation workflow", async () => {
  const creation = await read("lib/jobs/createServiceJob.ts");
  const status = await read("lib/jobs/changeJobStatus.ts");
  const sql = await read(migration);
  assert.match(creation, /create_service_job_with_confirmation_origin/);
  assert.match(status, /confirm_registered_service_job/);
  assert.match(sql, /foreign key\(business_id,service_job_id\) references public.jobs/);
});

test("foundation is private and disabled without a dispatcher or backfill", async () => {
  const sql = await read(migration);
  assert.match(sql, /enabled boolean not null default false/);
  assert.match(sql, /then 'pending' else 'suppressed'/);
  assert.match(sql, /revoke all on public.booking_confirmation_origins/);
  assert.match(sql, /created_at < \(select installed_at/);
  assert.doesNotMatch(sql, /create\s+trigger/i);
  assert.doesNotMatch(sql, /exp\.host|https:\/\//);
});
