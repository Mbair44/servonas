import test from "node:test";
import assert from "node:assert/strict";
import {
  quoteSetupServiceSelection,
  setupServiceSelectionFingerprint,
  setupServiceSelectionSnapshot,
  readAcceptedRentalSetup,
} from "../lib/rentalSetupService.ts";
import {reconcileSetupProductIds} from "../lib/setupSelectionFreshness.ts";

const rule = {
  enabled: true,
  name: "Furniture setup",
  description: null,
  minimumChargeCents: 1500,
  pricesByCategory: { Tables: 300, Chairs: 50 },
  productOverrides: {} as Record<string, number | null>,
};
const equipment = [
  { inventoryItemId: "table-1", category: "Tables", quantity: 4 },
  { inventoryItemId: "chair-1", category: "Chairs", quantity: 24 },
];

test("per-product selection applies one minimum to paid services", () => {
  const tables = quoteSetupServiceSelection(rule, { selectedProductIds: ["table-1"], equipment });
  assert.equal(tables.rawServiceSubtotalCents, 1200);
  assert.equal(tables.minimumChargeAdjustmentCents, 300);
  assert.equal(tables.feeCents, 1500);

  const both = quoteSetupServiceSelection(rule, { selectedProductIds: ["table-1", "chair-1"], equipment });
  assert.equal(both.rawServiceSubtotalCents, 2400);
  assert.equal(both.minimumChargeAdjustmentCents, 0);
  assert.equal(both.feeCents, 2400);
});

test("approved setup minimum applies once across table and chair quantity thresholds", () => {
  const cases = [
    { category: "Tables", quantity: 4, fee: 1500 },
    { category: "Tables", quantity: 5, fee: 1500 },
    { category: "Tables", quantity: 6, fee: 1800 },
    { category: "Chairs", quantity: 10, fee: 1500 },
    { category: "Chairs", quantity: 30, fee: 1500 },
    { category: "Chairs", quantity: 40, fee: 2000 },
  ];
  for (const [index, scenario] of cases.entries()) {
    const id = `threshold-${index}`;
    const quote = quoteSetupServiceSelection(rule, {
      selectedProductIds: [id],
      equipment: [{ inventoryItemId: id, category: scenario.category, quantity: scenario.quantity }],
    });
    assert.equal(quote.feeCents, scenario.fee, `${scenario.quantity} ${scenario.category}`);
    assert.equal(quote.minimumChargeAdjustmentCents, Math.max(0, 1500 - scenario.quantity * (scenario.category === "Tables" ? 300 : 50)));
  }
  const mixed = quoteSetupServiceSelection(rule, { selectedProductIds: ["table-1", "chair-1"], equipment });
  assert.equal(mixed.feeCents, 2400);
});

test("complimentary selections are eligible but exempt from the minimum", () => {
  const quote = quoteSetupServiceSelection({ ...rule, productOverrides: { "chair-1": 0 } }, {
    selectedProductIds: ["chair-1"], equipment,
  });
  assert.equal(quote.selectedProducts[0].overrideMode, "complimentary");
  assert.equal(quote.feeCents, 0);
  assert.equal(quote.minimumChargeAdjustmentCents, 0);
});

test("null, absent and positive overrides preserve distinct semantics", () => {
  assert.throws(() => quoteSetupServiceSelection({ ...rule, productOverrides: { "chair-1": null } }, {
    selectedProductIds: ["chair-1"], equipment,
  }), /unavailable/);
  const inherited = quoteSetupServiceSelection(rule, { selectedProductIds: ["chair-1"], equipment });
  assert.equal(inherited.selectedProducts[0].overrideMode, "inherited");
  const custom = quoteSetupServiceSelection({ ...rule, productOverrides: { "chair-1": 75 } }, {
    selectedProductIds: ["chair-1"], equipment,
  });
  assert.equal(custom.selectedProducts[0].unitRateCents, 75);
  assert.equal(custom.selectedProducts[0].overrideMode, "custom");
});

test("package and direct representations aggregate canonical equipment exactly once", () => {
  const quote = quoteSetupServiceSelection(rule, {
    selectedProductIds: ["table-1"],
    equipment: [
      { inventoryItemId: "table-1", category: "Tables", quantity: 4 },
      { inventoryItemId: "table-1", category: "Tables", quantity: 2 },
    ],
    packageRevision: "package-revision-1",
    packageComposition: [{ packageId: "p1", quantity: 1, components: [{ inventoryItemId: "table-1", quantity: 4 }] }],
  });
  assert.equal(quote.selectedProducts[0].quantity, 6);
  assert.equal(quote.feeCents, 1800);
  assert.equal(quote.packageRevision, "package-revision-1");
});

test("invalid, stale and cross-tenant-like selections fail closed", () => {
  assert.throws(() => quoteSetupServiceSelection(rule, { selectedProductIds: ["not-in-cart"], equipment }), /unavailable/);
  const fingerprint = setupServiceSelectionFingerprint({ selectedProductIds: ["table-1"], equipment });
  assert.throws(() => quoteSetupServiceSelection(rule, {
    selectedProductIds: ["table-1"], equipment, expectedSelectionFingerprint: `${fingerprint}-stale`,
  }), /stale/);
});

test("setup choices follow the current physical equipment and do not revive after removal", () => {
  const partiallyRemoved = reconcileSetupProductIds(["table-1", "chair-1"], ["table-1"]);
  assert.deepEqual(partiallyRemoved, ["table-1"]);
  const fullyRemoved = reconcileSetupProductIds(partiallyRemoved, []);
  assert.deepEqual(fullyRemoved, []);
  assert.deepEqual(reconcileSetupProductIds(fullyRemoved, ["table-1", "chair-1"]), []);
  assert.deepEqual(reconcileSetupProductIds(["table-1"], ["table-1"]), ["table-1"]);
});

test("version 2 snapshots preserve legacy readers and immutable rates", () => {
  const quote = quoteSetupServiceSelection(rule, { selectedProductIds: ["table-1"], equipment });
  const snapshot = setupServiceSelectionSnapshot(rule, quote);
  const accepted = readAcceptedRentalSetup({ setupService: snapshot });
  assert.equal(snapshot.version, 2);
  assert.equal(snapshot.rawServiceSubtotalCents, 1200);
  assert.equal(accepted?.feeCents, 1500);
  assert.deepEqual(accepted?.equipment.map(item => [item.key, item.quantity]), [["table-1", 4]]);
});

