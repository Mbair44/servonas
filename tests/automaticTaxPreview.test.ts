import assert from "node:assert/strict";
import test from "node:test";
import { AutomaticTaxPreviewError, previewBookingTax, type AutomaticTaxPreviewDb } from "../lib/automaticTaxPreview.ts";

const businessId = "00000000-0000-4000-8000-000000000001";
const address = { line1: "1 Main St", city: "Phoenix", state: "AZ", postal_code: "85001", country: "US" };
const automatic = { tax_enabled: true, tax_calculation_method: "automatic", tax_display_mode: "exclusive", default_tax_rate_basis_points: 0, default_invoice_item_taxable: true };
const manual = { ...automatic, tax_calculation_method: "manual", default_tax_rate_basis_points: 825 };
const disabled = { ...manual, tax_enabled: false };

function db(settings: typeof automatic | null, account: string | null = "acct_tenant", failures: { settings?: unknown; account?: unknown } = {}) {
  const calls: Array<{ table: string; filters: Array<[string, string]> }> = [];
  const client = { from(table: "business_billing_settings" | "business_payment_accounts") { const filters: Array<[string, string]> = []; const query = { select() { return query; }, eq(column: string, value: string) { filters.push([column, value]); return query; }, async maybeSingle() { calls.push({ table, filters }); return table === "business_billing_settings" ? { data: settings, error: failures.settings ?? null } : { data: account ? { provider_account_id: account } : null, error: failures.account ?? null }; } }; return query; } } as unknown as AutomaticTaxPreviewDb;
  return { client, calls };
}
function input(overrides: Partial<Parameters<typeof previewBookingTax>[1]> = {}) { return { businessId, lines: [{ id: "rental", amountCents: 1001, taxable: true }, { id: "addon", amountCents: 500, taxable: false, discountEligible: false }], delivery: { id: "delivery", amountCents: 199, taxable: true }, discountCents: 100, discountIncludesDelivery: true, address, depositPercent: 25, ...overrides }; }

test("uses tenant Stripe Tax with discounted taxable lines and preserves integer cents", async () => {
  const fixture = db(automatic); let requested: unknown;
  const result = await previewBookingTax(fixture.client, input(), { createProvider: (account, taxAddress, mode) => async lines => { requested = { account, taxAddress, mode, lines }; return { calculationId: "tax_calc", lines: [{ id: "rental", taxCents: 72 }, { id: "delivery", taxCents: 14 }] }; } });
  assert.deepEqual(requested, { account: "acct_tenant", taxAddress: address, mode: "exclusive", lines: [{ id: "rental", amountCents: 918, taxable: true, discountCents: 83 }, { id: "delivery", amountCents: 182, taxable: true, discountCents: 17 }] });
  assert.deepEqual({ tax: result.taxCents, total: result.totalCents, deposit: result.depositCents }, { tax: 86, total: 1686, deposit: 422 });
  assert.equal(result.snapshot.calculationId, "tax_calc");
  assert.deepEqual(fixture.calls, [{ table: "business_billing_settings", filters: [["business_id", businessId]] }, { table: "business_payment_accounts", filters: [["business_id", businessId], ["provider", "stripe"]] }]);
});

test("preserves manual, disabled, inclusive, and exempt semantics without invoking a provider", async () => {
  for (const settings of [{ ...manual, tax_display_mode: "inclusive" }, disabled]) { const fixture = db(settings); const result = await previewBookingTax(fixture.client, input({ customerTaxExempt: settings.tax_enabled === true }), { createProvider: () => async () => { throw new Error("must not call"); } }); assert.equal(result.taxCents, 0); assert.equal(fixture.calls.length, 1); }
  const fixture = db(manual); const result = await previewBookingTax(fixture.client, input({ discountCents: 0 })); assert.deepEqual({ tax: result.taxCents, total: result.totalCents }, { tax: 99, total: 1799 });
});

test("rejects missing tax configuration, tenant account, address, and provider failures without fallback", async () => {
  await assert.rejects(() => previewBookingTax(db(null).client, input()), (error: unknown) => error instanceof AutomaticTaxPreviewError && error.code === "TAX_CONFIGURATION_UNAVAILABLE");
  await assert.rejects(() => previewBookingTax(db(automatic, null).client, input()), (error: unknown) => error instanceof AutomaticTaxPreviewError && error.code === "TAX_CONFIGURATION_UNAVAILABLE");
  await assert.rejects(() => previewBookingTax(db(automatic).client, input({ address: { ...address, city: "" } })), (error: unknown) => error instanceof AutomaticTaxPreviewError && error.code === "TAX_ADDRESS_INVALID");
  await assert.rejects(() => previewBookingTax(db(automatic).client, input(), { createProvider: () => async () => { throw new Error("Stripe unavailable"); } }), (error: unknown) => error instanceof AutomaticTaxPreviewError && error.code === "TAX_PROVIDER_UNAVAILABLE");
});

test("only performs tenant-scoped reads and makes no persistent database mutations", async () => {
  const fixture = db(automatic);
  await previewBookingTax(fixture.client, input({ lines: [{ id: "rental", amountCents: 100, taxable: false }], delivery: { id: "delivery", amountCents: 0, taxable: false } }), { createProvider: () => async () => { throw new Error("not reached"); } });
  assert.ok(fixture.calls.every(call => call.filters.some(([column, value]) => column === "business_id" && value === businessId)));
  assert.ok(fixture.calls.every(call => !["insert", "update", "upsert", "delete"].includes(call.table)));
});
