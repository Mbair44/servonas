import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { canManageCustomers } from "../lib/access.ts";
import { loadMobileBookingConfig } from "../lib/mobileBookingConfig.ts";
import { MobileApiError, parseMobileBearerToken, requireMobileWorkspace } from "../lib/mobileApi.ts";
import { mobileBookingConfigResponseSchema } from "../packages/shared/src/index.ts";

const businessId = "00000000-0000-4000-8000-000000000001";
const requestId = "00000000-0000-4000-8000-000000000002";

type Result = { data: unknown; error: null; count?: number | null };
class Query {
  private readonly result: Result;
  private readonly calls: string[];
  constructor(result: Result, calls: string[]) { this.result = result; this.calls = calls; }
  select(columns: string) { this.calls.push(`select:${columns}`); return this; }
  eq(column: string, value: unknown) { this.calls.push(`eq:${column}=${value}`); return this; }
  order(column: string) { this.calls.push(`order:${column}`); return this; }
  maybeSingle() { this.calls.push("maybeSingle"); return this; }
  then<TResult1 = Result, TResult2 = never>(onfulfilled?: ((value: Result) => TResult1 | PromiseLike<TResult1>) | null, onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null) {
    return Promise.resolve(this.result).then(onfulfilled, onrejected);
  }
}

function configFixture() {
  return {
    businesses: { id: businessId, industry_profile: "party_rental", timezone: "America/Phoenix", tax_rate: 8.3 },
    booking_settings: {
      enabled: true, timezone: "America/Phoenix", minimum_notice_hours: 2, maximum_days_ahead: 60, buffer_minutes: 30,
      auto_confirm: false, collect_address: true, daily_appointment_limit: null, intake_questions: ["Gate code?"], rental_deposit_percent: 25,
      rental_duration_minutes: 240, standard_rental_hours: 24, allow_multi_day_rentals: false, additional_day_pricing_type: "full_price",
      additional_day_discount_percent: 0, additional_day_flat_rate_cents: null, max_rental_days: null, allow_extended_rental: false,
      additional_hour_price_cents: 0, overnight_available: false, overnight_price_cents: 0, allow_same_day_multiple_bookings: false,
      enforce_minimum_notice_for_staff_job_updates: true,
    },
    delivery_fee_settings: null, booking_availability: [], booking_blackouts: [], tax_rates: [], business_billing_settings: null,
    discounts: [], business_pricing_profiles: null,
  };
}

function mockDatabase(rows = configFixture()) {
  const calls: string[] = [];
  return {
    calls,
    from(table: keyof typeof rows) { calls.push(`from:${table}`); return new Query({ data: rows[table], error: null }, calls); },
  };
}

test("booking config requires a bearer credential, office role, and a current tenant workspace", async () => {
  assert.throws(() => parseMobileBearerToken(new Request("https://example.test")), (error: unknown) => error instanceof MobileApiError && error.code === "UNAUTHENTICATED");
  assert.equal(canManageCustomers("owner"), true);
  assert.equal(canManageCustomers("admin"), true);
  assert.equal(canManageCustomers("manager"), true);
  assert.equal(canManageCustomers("staff"), false);
  assert.throws(() => requireMobileWorkspace({ workspaces: [{ id: businessId, displayName: "Tenant A", membershipRole: "owner", technicianEligible: false, availableCapabilities: [] }] } as never, "00000000-0000-4000-8000-000000000099"), (error: unknown) => error instanceof MobileApiError && error.code === "FORBIDDEN");

  const route = await readFile(new URL("../app/api/v1/mobile/businesses/[businessId]/booking-config/route.ts", import.meta.url), "utf8");
  for (const marker of ["createMobileAuthorizationContext(request)", "requireMobileWorkspace(context, businessId)", "canManageCustomers(workspace.membershipRole)", "mobileBookingConfigDataSchema.parse(config)"]) assert.ok(route.includes(marker), marker);
});

test("booking config uses only tenant-scoped read queries and preserves persisted nulls", async () => {
  const db = mockDatabase();
  const config = await loadMobileBookingConfig(db as never, businessId);
  const helper = await readFile(new URL("../lib/mobileBookingConfig.ts", import.meta.url), "utf8");
  assert.equal(config?.delivery, null);
  assert.equal(config?.tax.billing, null);
  assert.equal(config?.deposit?.rentalDepositPercent, 25);
  assert.deepEqual(config?.customFields, ["Gate code?"]);
  assert.equal(config?.scheduling?.dailyAppointmentLimit, null);
  assert.equal(config?.scheduling?.additionalDayFlatRateCents, null);
  assert.equal(config?.manualBookingEntitlement, null);
  for (const table of ["booking_settings", "delivery_fee_settings", "booking_availability", "booking_blackouts", "tax_rates", "business_billing_settings", "discounts", "business_pricing_profiles"]) {
    assert.ok(db.calls.includes(`from:${table}`), table);
  }
  assert.equal(db.calls.filter(call => call === `eq:business_id=${businessId}`).length, 8);
  assert.ok(db.calls.includes(`eq:id=${businessId}`));
  assert.match(helper, /db\.from\("discounts"\)[^\n]*\.eq\("business_id", businessId\)\.eq\("is_active", true\)/, "only active discounts are returned");
  assert.ok(db.calls.every(call => !/^(insert|update|delete|upsert|rpc)/.test(call)), "read-only configuration lookup");
  assert.doesNotMatch(helper, /\.(?:insert|update|delete|upsert|rpc)\(/, "configuration lookup cannot mutate or claim allowances");
});

test("booking config contract accepts the endpoint shape and rejects semantic additions", async () => {
  const config = await loadMobileBookingConfig(mockDatabase() as never, businessId);
  if (!config) throw new Error("Expected tenant configuration fixture.");
  const response = { requestId, data: config };
  const withPickup = { ...config, pickup: {} };
  const withCalculatedAllowance = { ...config, manualBookingEntitlement: { planKey: "starter", rolloutEnabled: true, remaining: 4 } };
  const withUnknownStatus = { ...config, bookingStatuses: ["unknown"] };
  assert.equal(mobileBookingConfigResponseSchema.safeParse(response).success, true);
  assert.equal(mobileBookingConfigResponseSchema.safeParse({ requestId, data: withPickup }).success, false);
  assert.equal(mobileBookingConfigResponseSchema.safeParse({ requestId, data: withCalculatedAllowance }).success, false);
  assert.equal(mobileBookingConfigResponseSchema.safeParse({ requestId, data: withUnknownStatus }).success, false);
});

test("typed mobile client delegates response parsing and safe errors to mobileGet", async () => {
  const api = await readFile(new URL("../apps/mobile/lib/api.ts", import.meta.url), "utf8");
  assert.match(api, /mobileBookingConfig\(businessId:string,signal\?:AbortSignal\):Promise<MobileBookingConfigData>/);
  assert.match(api, /mobileApiPaths\.bookingConfig\.replace\(":businessId",encodeURIComponent\(businessId\)\)/);
  assert.match(api, /mobileBookingConfigResponseSchema,signal/);
  assert.match(api, /try\{return schema\.parse\(body\)\.data;\}catch\(error\)\{throw new MobileApiError\(0,invalidResponseMessage\(body,error,"mobile"\)\);\}/);
});
