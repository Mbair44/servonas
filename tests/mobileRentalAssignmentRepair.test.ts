import assert from "node:assert/strict";
import test from "node:test";
import { mobileRentalBookingRequestSchema, mobileRentalQuotePreviewDataSchema } from "../packages/shared/src/index.ts";
import { projectMobileQuoteAvailability } from "../lib/mobileRentalQuoteResponse.ts";
import { validateMobileRentalTechnicians, saveMobileRentalTechnicians, mobileRentalTechniciansMatch } from "../lib/mobileRentalAssignments.ts";

const business = "00000000-0000-4000-8000-000000000001";
const technician = "00000000-0000-4000-8000-000000000002";
const job = "00000000-0000-4000-8000-000000000003";
const request = "00000000-0000-4000-8000-000000000004";

test("quote projects the strict availability contract without leaking internal fields", () => {
  const availability = { timezone: "America/Phoenix", available: true, conflicts: [], availability: [], packageResources: [] };
  const quote = {
    workspace: { id: business, displayName: "Rental business", membershipRole: "manager", technicianEligible: false, availableCapabilities: [] },
    quoteFingerprint: "a".repeat(64), timezone: "America/Phoenix", availability,
    lines: [], addons: [], setupService: { selected: false, eligible: false, rawServiceSubtotalCents: 0,
      minimumChargeAdjustmentCents: 0, feeCents: 0, selectedProducts: [] },
    subtotalCents: 0, discountCents: 0, deliveryFeeCents: 0, taxCents: 0, totalCents: 0,
    depositCents: 0, balanceDueCents: 0, taxDisplayMode: "exclusive", delivery: null,
  };
  assert.equal(mobileRentalQuotePreviewDataSchema.safeParse(quote).success, false);
  assert.equal(mobileRentalQuotePreviewDataSchema.safeParse({
    ...quote, availability: projectMobileQuoteAvailability(availability),
  }).success, true);
});

test("rental booking accepts optional unique technician IDs", () => {
  const base = { idempotencyKey: request, rentalDate: "2027-06-16", customer: { existingCustomerId: business },
    delivery: { address: "123 Main", city: "Phoenix", zip: "85001" },
    items: [{ inventoryItemId: job, quantity: 1 }] };
  for (const technicianIds of [undefined, [], [technician]]) {
    assert.equal(mobileRentalBookingRequestSchema.safeParse({ ...base, technicianIds }).success, true);
  }
  assert.equal(mobileRentalBookingRequestSchema.safeParse({ ...base, technicianIds: [technician, technician] }).success, false);
});

test("assignment eligibility is checked for the requested tenant and fails closed", async () => {
  const calls: unknown[] = [];
  const db = { rpc: async (name: string, args: unknown) => {
    calls.push({ name, args }); return { data: false, error: null };
  } };
  assert.equal(await validateMobileRentalTechnicians(db as never, business, []), "valid");
  assert.equal(await validateMobileRentalTechnicians(db as never, business, [technician]), "ineligible");
  assert.deepEqual(calls, [{ name: "is_assignable_technician_v1", args: { p_business_id: business, p_technician_id: technician } }]);
  const failed = { rpc: async () => ({ data: null, error: { code: "unavailable" } }) };
  assert.equal(await validateMobileRentalTechnicians(failed as never, business, [technician]), "unavailable");
});

test("booking assignment uses the authenticated canonical sync for empty and selected lists", async () => {
  for (const ids of [[], [technician]]) {
    const calls: unknown[] = [];
    const db = { rpc: async (name: string, args: unknown) => { calls.push({ name, args }); return { error: null }; } };
    assert.equal(await saveMobileRentalTechnicians(db as never, job, ids, request), true);
    assert.deepEqual(calls, [{ name: "set_job_technicians_with_rental_sync_v1",
      args: { p_job_id: job, p_technician_ids: ids, p_request_id: request } }]);
  }
  const failed = { rpc: async () => ({ error: { code: "42501" } }) };
  assert.equal(await saveMobileRentalTechnicians(failed as never, job, [technician], request), false);
});

test("retry checks current tenant assignments without modifying them", async () => {
  const filters: unknown[] = [];
  const query = {
    select() { return this; },
    eq(column: string, value: unknown) { filters.push([column, value]); return this; },
    then(resolve: (v: unknown) => void) { resolve({ data: [{ technician_id: technician, assignment_role: "primary" }], error: null }); },
  };
  const db = { from: () => query };
  assert.equal(await mobileRentalTechniciansMatch(db as never, business, job, [technician]), true);
  assert.equal(await mobileRentalTechniciansMatch(db as never, business, job, []), false);
  assert.deepEqual(filters.slice(0, 3), [["business_id", business], ["job_id", job], ["is_active", true]]);
});
