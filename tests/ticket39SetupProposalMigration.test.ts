import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
const read=(path:string)=>readFile(new URL(`../${path}`,import.meta.url),"utf8");
test("setup proposals extend the existing lifecycle without booking or payment mutation",async()=>{
 const migration=await read("supabase/migrations/20261211000400_ticket39_setup_amendment_proposals.sql");
 assert.match(migration,/amendment_type='setup_change'/);
 assert.match(migration,/'proposal_only'/);
 assert.match(migration,/create_booking_amendment_revision/);
 assert.match(migration,/transition_booking_amendment_revision/);
 assert.match(migration,/persist_booking_amendment_financial_snapshot/);
 assert.match(migration,/for update/);
 assert.match(migration,/pg_advisory_xact_lock/);
 assert.match(migration,/p_base_booking_revision/);
 assert.match(migration,/total_cents/);
 assert.match(migration,/amount_paid_cents/);
 assert.match(migration,/from public,anon,authenticated/);
 assert.doesNotMatch(migration,/update public\.bookings|insert into public\.(payments|booking_inventory_reservations)|stripe|http/i);
});
test("setup proposal route is owner/admin only and never calls commit or providers",async()=>{
 const route=await read("app/api/workspace/[businessSlug]/amendments/setup-proposal/route.ts");
 const preview=await read("lib/bookingManage/amendmentPreview.ts");
 assert.match(route,/\['owner','admin'\]/);
 assert.match(route,/create_ticket39_setup_amendment_proposal/);
 assert.ok(route.indexOf('body.action==="preview"')<route.indexOf('db.rpc("create_ticket39_setup_amendment_proposal"'));
 const panel=await read("components/SetupAmendmentProposalPanel.tsx");
 assert.match(panel,/postProposal\("preview"\)/);assert.match(panel,/postProposal\("save"/);
 assert.match(preview,/if\(!input\.setupProductIds\)await assertLegacyBookingChange/);
 assert.match(route,/previewBookingItemAmendment/);
 assert.doesNotMatch(route,/commit_booking_amendment|stripe|refundWorker|paymentIntent/i);
});
test("exact bundle rehearsal applies the additive proposal migration after the approved bundle",async()=>{
 const script=await read("scripts/test-jira39-production-bundle.sh");
 const bootstrap=await read("scripts/bootstrap-ticket39-supabase.sh");
 assert.match(bootstrap,/post_bundle_migrations=\([\s\S]*20261211000300_ticket39_assisted_bundle_booking\.sql[\s\S]*20261211000400_ticket39_setup_amendment_proposals\.sql/);
 assert.ok(script.indexOf("combined.sql")<script.indexOf("20261211000300_ticket39_assisted_bundle_booking.sql"));
 assert.ok(script.indexOf("20261211000300_ticket39_assisted_bundle_booking.sql")<script.indexOf("20261211000400_ticket39_setup_amendment_proposals.sql"));
 assert.ok(script.indexOf("20261211000400_ticket39_setup_amendment_proposals.sql")<script.indexOf("post-migration.sql"));
});

test("exact-bundle CI invokes executable PostgreSQL RPC behavior and concurrency assertions",async()=>{
 const runner=await read("scripts/test-jira39-additive-behavior.sh");
 const sql=await read("scripts/test-jira39-additive-behavior.sql");
 const rehearsal=await read("scripts/test-jira39-production-bundle.sh");
 assert.match(rehearsal,/test-jira39-additive-behavior\.sh/);
 assert.match(runner,/bundle_call.*same_key/);assert.match(runner,/proposal_call/);
 assert.match(runner,/inventory competition expected one success and one rejection/);
 assert.match(sql,/create_assisted_bundle_booking_v1/);assert.match(sql,/create_ticket39_setup_amendment_proposal/);
 assert.match(sql,/booking_inventory_reservations/);assert.match(sql,/booking_bundle_selections/);assert.match(sql,/booking_amendment_financial_snapshots/);
 assert.match(sql,/record_booking_amendment_acceptance_evidence/);assert.match(sql,/payments/);assert.match(sql,/booking_amendment_financial_adjustments/);
});
