// Run with Node 24, --experimental-test-module-mocks and --import tsx.
import assert from "node:assert/strict";
import test, { mock } from "node:test";

const businessId = "00000000-0000-4000-8000-000000000001";
const technicianId = "00000000-0000-4000-8000-000000000002";
const jobId = "00000000-0000-4000-8000-000000000003";
const requestKey = "00000000-0000-4000-8000-000000000004";
const bookingId = "00000000-0000-4000-8000-000000000005";
const customerId = "00000000-0000-4000-8000-000000000006";

test("rental creation honors optional assignments and rejects unauthorized selections", {
  skip: typeof mock.module !== "function",
}, async () => {
  let role = "manager", eligible = true, syncError = null;
  let calls = [];
  class MobileApiError extends Error {
    constructor(code, message, status) { super(message); this.code = code; this.status = status; }
  }
  const db = {
    from(table) {
      return {
        select() { return this; }, eq() { return this; },
        async maybeSingle() {
          if (table === "businesses") return { data: { id: businessId, timezone: "America/Phoenix", industry_profile: "party_rental" } };
          if (table === "customers") return { data: { first_name: "Test", last_name: "Customer", email: null, phone: "5555555555" } };
          return { data: null };
        },
        async single() { return { data: { status: "pending", total_cents: 1000 } }; },
      };
    },
    async rpc(name, args) {
      calls.push([name, args]);
      if (name === "is_assignable_technician_v1") return { data: eligible, error: null };
      if (name === "set_job_technicians_with_rental_sync_v1") return { error: syncError };
      if (name === "create_assisted_booking_with_confirmation_origin") return { data: [{ booking_id: bookingId, booking_number: 42 }], error: null };
      throw Error("Unexpected RPC " + name);
    },
  };
  const mockFile = (path, exports) => mock.module(new URL(path, import.meta.url), { exports });
  mockFile("../lib/mobileApi.ts", {
    MobileApiError, newMobileRequestId: () => requestKey,
    createMobileAuthorizationContext: async () => ({ supabase: db, user: { id: customerId } }),
    requireMobileWorkspace: (_context, id) => {
      if (id !== businessId) throw new MobileApiError("FORBIDDEN", "Workspace denied", 403);
      return { membershipRole: role };
    },
  });
  mockFile("../lib/mobileApiResponse.ts", {
    mobileSuccess: data => Response.json(data),
    mobileError: error => Response.json({ error: error.message }, { status: error.status }),
    handleMobileApiError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }),
  });
  mockFile("../lib/supabaseAdmin.ts", { getSupabaseAdmin: () => db });
  mockFile("../lib/bookingPush/schedule.ts", { scheduleBookingPush() {} });
  mockFile("../lib/pricing/manualBookings.ts", {
    claimManualBookingAllowance: async () => ({ allowed: true, usageId: null }),
    finalizeManualBookingAllowance: async () => {},
  });
  mockFile("../lib/rentalBookingJob.ts", { ensureRentalBookingJob: async () => jobId });
  mockFile("../lib/mobileRentalPreview.ts", {
    mobileRentalQuoteFingerprint: () => "a".repeat(64),
    previewMobileRentalQuote: async () => ({
      bundle: null, delivery: null, timezone: "America/Phoenix",
      quote: { lines: [{ id: technicianId, quantity: 1, unitPriceCents: 1000 }], addons: [],
        subtotalCents: 1000, discountCents: 0, deliveryFeeCents: 0, taxCents: 0,
        totalCents: 1000, depositCents: 0, taxableSubtotalCents: 1000,
        taxSnapshot: { lines: [{ id: "delivery" }], settings: {} } },
    }),
  });
  const { POST } = await import("../app/api/v1/mobile/businesses/[businessId]/bookings/rental/route.ts");
  const send = async (ids, tenant = businessId) => POST(new Request("https://example.test", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      idempotencyKey: requestKey, rentalDate: "2027-06-16",
      customer: { existingCustomerId: customerId }, delivery: { address: "123 Main", city: "Phoenix", zip: "85001" },
      items: [{ inventoryItemId: technicianId, quantity: 1 }], technicianIds: ids,
      schedule: { eventDate: "2027-06-16", eventStartTime: "09:00", pickupDate: "2027-06-16", pickupTime: "13:00" },
      reviewedQuoteFingerprint: "a".repeat(64),
      verifiedDelivery: { address: { line1: "123 Main", city: "Phoenix", state: "AZ", postalCode: "85001", country: "US" } },
    }),
  }), { params: Promise.resolve({ businessId: tenant }) });

  for (const ids of [[], [technicianId]]) {
    calls = [];
    const response = await send(ids);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).assignmentPending, false);
    assert.ok(calls.some(([name]) => name === "create_assisted_booking_with_confirmation_origin"));
    assert.deepEqual(calls.find(([name]) => name === "set_job_technicians_with_rental_sync_v1")[1].p_technician_ids, ids);
  }
  calls = []; eligible = false;
  assert.equal((await send([technicianId])).status, 400);
  assert.equal(calls.some(([name]) => name.startsWith("create_")), false);
  calls = []; role = "staff";
  assert.equal((await send([])).status, 403);
  assert.equal(calls.length, 0);
  role = "manager";
  assert.equal((await send([], "00000000-0000-4000-8000-000000000099")).status, 403);
  calls = []; eligible = true; syncError = { code: "42501" };
  const response = await send([technicianId]);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).assignmentPending, true);
});
