import { createHash } from "node:crypto";

export const RENTAL_SETUP_SERVICE_ID = "rental_setup_service";

export type SetupServiceRule = {
  enabled: boolean;
  name: string;
  description: string | null;
  minimumChargeCents: number;
  pricesByCategory: Record<string, number>;
  productOverrides?: Record<string, number | null>;
};

export type SetupServiceEquipment = {
  inventoryItemId: string;
  category: string;
  quantity: number;
};

export type SetupServiceSelection = {
  inventoryItemId: string;
  category: string;
  quantity: number;
  unitRateCents: number;
  pricingSource: "category" | "product_override";
  overrideMode: "inherited" | "custom" | "complimentary";
};

export type SetupServiceSelectionQuote = {
  contractVersion: 2;
  serviceId: typeof RENTAL_SETUP_SERVICE_ID;
  selected: boolean;
  eligible: boolean;
  selectedProducts: SetupServiceSelection[];
  eligibleEquipmentQuantities: Record<string, number>;
  rawServiceSubtotalCents: number;
  minimumChargeAdjustmentCents: number;
  feeCents: number;
  selectionFingerprint: string;
  packageRevision?: string | null;
  packageComposition?: unknown;
};

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function cents(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validQuantity(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function setupServiceSelectionFingerprint(input: {
  selectedProductIds: readonly string[];
  equipment: readonly SetupServiceEquipment[];
  packageRevision?: string | null;
  packageComposition?: unknown;
}): string {
  const canonical = stableJson({
    selectedProductIds: [...input.selectedProductIds].sort(),
    equipment: [...input.equipment].sort((a, b) => a.inventoryItemId.localeCompare(b.inventoryItemId)),
    packageRevision: input.packageRevision ?? null,
    packageComposition: input.packageComposition ?? null,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export function quoteSetupServiceSelection(
  rule: SetupServiceRule | undefined,
  input: {
    selectedProductIds: readonly string[];
    equipment: readonly SetupServiceEquipment[];
    packageRevision?: string | null;
    packageComposition?: unknown;
    expectedSelectionFingerprint?: string;
  },
): SetupServiceSelectionQuote {
  if (!rule?.enabled) return {
    contractVersion: 2, serviceId: RENTAL_SETUP_SERVICE_ID, selected: false, eligible: false,
    selectedProducts: [], eligibleEquipmentQuantities: {}, rawServiceSubtotalCents: 0,
    minimumChargeAdjustmentCents: 0, feeCents: 0, selectionFingerprint: setupServiceSelectionFingerprint(input),
    packageRevision: input.packageRevision ?? null, packageComposition: input.packageComposition,
  };
  const fingerprint = setupServiceSelectionFingerprint(input);
  if (input.expectedSelectionFingerprint !== undefined && input.expectedSelectionFingerprint !== fingerprint) {
    throw Error("Setup service selection is stale. Refresh the rental quote.");
  }
  const rows = new Map<string, SetupServiceEquipment>();
  for (const row of input.equipment) {
    if (!row.inventoryItemId.trim() || typeof row.category !== "string" || !validQuantity(row.quantity)) {
      throw Error("Setup service equipment quantities could not be verified.");
    }
    const prior = rows.get(row.inventoryItemId);
    const quantity = (prior?.quantity ?? 0) + row.quantity;
    if (!Number.isSafeInteger(quantity)) throw Error("Setup service equipment quantities could not be verified.");
    rows.set(row.inventoryItemId, { ...row, quantity });
  }
  const selectedIds = new Set(input.selectedProductIds);
  if ([...selectedIds].some(id => !rows.has(id))) throw Error("Setup service selection contains an unavailable product.");
  const selectedProducts: SetupServiceSelection[] = [];
  for (const id of selectedIds) {
    const row = rows.get(id)!;
    const hasOverride = Object.hasOwn(rule.productOverrides ?? {}, id);
    const override = hasOverride ? rule.productOverrides![id] : undefined;
    const inherited = !hasOverride && Object.hasOwn(rule.pricesByCategory, row.category);
    const rate = hasOverride ? override : inherited ? rule.pricesByCategory[row.category] : undefined;
    if (rate === null || rate === undefined || !cents(rate)) throw Error(`Setup service is unavailable for ${id}.`);
    selectedProducts.push({
      inventoryItemId: id, category: row.category, quantity: row.quantity, unitRateCents: rate,
      pricingSource: hasOverride ? "product_override" : "category",
      overrideMode: hasOverride ? rate === 0 ? "complimentary" : "custom" : "inherited",
    });
  }
  const raw = selectedProducts.reduce((sum, row) => sum + row.quantity * row.unitRateCents, 0);
  if (!Number.isSafeInteger(raw)) throw Error("Setup service pricing could not be verified.");
  const adjustment = raw > 0 ? Math.max(0, rule.minimumChargeCents - raw) : 0;
  return {
    contractVersion: 2, serviceId: RENTAL_SETUP_SERVICE_ID, selected: selectedProducts.length > 0,
    eligible: selectedProducts.length > 0, selectedProducts,
    eligibleEquipmentQuantities: Object.fromEntries(selectedProducts.map(row => [row.inventoryItemId, row.quantity])),
    rawServiceSubtotalCents: raw, minimumChargeAdjustmentCents: adjustment, feeCents: raw + adjustment,
    selectionFingerprint: fingerprint, packageRevision: input.packageRevision ?? null, packageComposition: input.packageComposition,
  };
}

export function eligibleSetupProducts(rule: SetupServiceRule, equipment: readonly SetupServiceEquipment[]) {
  return equipment.flatMap(row => {
    const hasOverride = Object.hasOwn(rule.productOverrides ?? {}, row.inventoryItemId);
    const rate = hasOverride ? rule.productOverrides![row.inventoryItemId] : rule.pricesByCategory[row.category];
    if (!rule.enabled || !row.inventoryItemId.trim() || !validQuantity(row.quantity) || !cents(rate)) return [];
    return quoteSetupServiceSelection(rule, { selectedProductIds: [row.inventoryItemId], equipment: [row] }).selectedProducts;
  });
}

export function setupServiceSelectionSnapshot(rule: SetupServiceRule, quote: SetupServiceSelectionQuote) {
  return {
    version: 2, serviceId: RENTAL_SETUP_SERVICE_ID, offered: true, eligible: quote.eligible, selected: quote.selected,
    name: rule.name, description: rule.description, quantities: { ...quote.eligibleEquipmentQuantities },
    pricesByCategory: { ...rule.pricesByCategory }, productOverrides: { ...rule.productOverrides },
    minimumChargeCents: rule.minimumChargeCents, feeCents: quote.feeCents,
    selectedProducts: quote.selectedProducts.map(row => ({ ...row })),
    rawServiceSubtotalCents: quote.rawServiceSubtotalCents,
    minimumChargeAdjustmentCents: quote.minimumChargeAdjustmentCents,
    selectionFingerprint: quote.selectionFingerprint, packageRevision: quote.packageRevision,
    packageComposition: quote.packageComposition,
  };
}

export function groupSetupQuantities(
  items: Iterable<{ id: string; category: string; quantity: number }>,
  overrides?: Record<string, number | null>,
) {
  const quantities = new Map<string, number>();
  for (const { id, category, quantity } of items) {
    const key = overrides && Object.hasOwn(overrides, id) ? id : category;
    quantities.set(key, (quantities.get(key) ?? 0) + quantity);
  }
  return Object.fromEntries(quantities);
}

function eligibleEquipment(quantities: unknown, prices: Record<string, unknown>, overrides: Record<string, unknown>) {
  return Object.entries(record(quantities) ?? {}).flatMap(([key, quantity]) => {
    const rate = Object.hasOwn(overrides, key) ? overrides[key] : Object.hasOwn(prices, key) ? prices[key] : undefined;
    return key.trim() && cents(quantity) && quantity > 0 && cents(rate) ? [{ key, quantity, rate }] : [];
  });
}

export function calculateSetupServiceFee(rule: SetupServiceRule | undefined, quantities: Record<string, number>) {
  if (!rule?.enabled) return { eligible: false, feeCents: 0 };
  const equipment = eligibleEquipment(quantities, rule.pricesByCategory, rule.productOverrides ?? {});
  const feeCents = Math.max(rule.minimumChargeCents, equipment.reduce((sum, item) => sum + item.quantity * item.rate, 0));
  return equipment.length && cents(feeCents) ? { eligible: true, feeCents } : { eligible: false, feeCents: 0 };
}

export function setupServiceSnapshot(rule: SetupServiceRule, quantities: Record<string, number>, feeCents: number, selected: boolean) {
  return {
    version: 1, serviceId: RENTAL_SETUP_SERVICE_ID, offered: true, eligible: true, selected,
    name: rule.name, description: rule.description, quantities: { ...quantities },
    pricesByCategory: { ...rule.pricesByCategory }, productOverrides: { ...rule.productOverrides },
    minimumChargeCents: rule.minimumChargeCents, feeCents: selected ? feeCents : 0,
  };
}

export function readAcceptedRentalSetup(taxSnapshot: unknown) {
  const setup = record(record(taxSnapshot)?.setupService);
  if (!setup || setup.eligible === false || setup.offered === false) return null;
  if (setup.version !== undefined && (setup.version !== 1 && setup.version !== 2 ||
      setup.serviceId !== RENTAL_SETUP_SERVICE_ID || setup.eligible !== true || setup.offered !== true)) return null;
  const prices = record(setup.pricesByCategory);
  const overrides = record(setup.productOverrides) ?? {};
  const versionedProducts = setup.version === 2 && Array.isArray(setup.selectedProducts)
    ? setup.selectedProducts.map(record).filter((row): row is Record<string, unknown> => Boolean(row))
    : [];
  const equipment = versionedProducts.length
    ? versionedProducts.flatMap(row => typeof row.inventoryItemId === "string" && typeof row.quantity === "number" &&
      Number.isSafeInteger(row.quantity) && row.quantity > 0 && cents(row.unitRateCents)
      ? [{ key: row.inventoryItemId, quantity: row.quantity, rate: row.unitRateCents }] : [])
    : eligibleEquipment(setup.quantities, prices ?? {}, overrides);
  const name = typeof setup.name === "string" ? setup.name : "";
  const description = typeof setup.description === "string" ? setup.description : null;

  if (setup.selected === false && (setup.offered === true || setup.eligible === true) &&
      (setup.feeCents === undefined || setup.feeCents === 0)) {
    return { selected: false, name, description, feeCents: 0, equipment };
  }

  // Pre-versioned checkout only wrote this complete shape on a selected purchase.
  const legacyPurchase = setup.version === undefined && setup.selected === undefined &&
    prices !== undefined && cents(setup.minimumChargeCents) && setup.eligible === undefined && setup.offered === undefined;
  if (!(setup.selected === true || legacyPurchase) || !name.trim() ||
      !equipment.length || !cents(setup.feeCents)) return null;
  return { selected: true, name, description, feeCents: setup.feeCents, equipment };
}

type InvoiceSetupLine = {
  id: string;
  name_snapshot: string;
  description_snapshot: string | null;
  quantity: number;
  unit_type_snapshot: string;
  unit_price_cents: number;
  line_total_cents: number;
  tax_provider_metadata?: { serviceId?: string; productId?: string } | null;
};

/** Project a historical combined visit line without increasing the invoice total. */
export function rentalSetupInvoiceLines(
  lines: readonly InvoiceSetupLine[],
  invoice: { grand_total_cents: number; subtotal_cents: number; tax_total_cents: number },
  booking: { total_cents: number; tax_snapshot: unknown } | null,
) {
  if (lines.some(line => line.tax_provider_metadata?.serviceId === RENTAL_SETUP_SERVICE_ID)) return lines;
  const setup = readAcceptedRentalSetup(booking?.tax_snapshot);
  if (!setup?.selected || booking?.total_cents !== invoice.grand_total_cents) return lines;
  const [visit] = lines;
  if (lines.length !== 1 || visit.unit_type_snapshot !== "visit" || visit.quantity !== 1 ||
      visit.unit_price_cents !== invoice.subtotal_cents) return lines;

  const rawSnapshot = record(booking.tax_snapshot);
  const rawSetup = record(rawSnapshot?.setupService);
  const allocations = Array.isArray(rawSetup?.invoiceLineAllocations) ? rawSetup.invoiceLineAllocations.map(record).filter((line): line is Record<string, unknown> => Boolean(line)) : [];
  if (allocations.length) {
    const valid = allocations.every(line => typeof line.id === "string" && typeof line.productId === "string" &&
      typeof line.description === "string" && Number.isSafeInteger(line.quantity) && Number(line.quantity) > 0 &&
      cents(line.unitRateCents) && cents(line.grossCents) && cents(line.discountCents) && cents(line.netCents) && cents(line.taxCents));
    const minimum = rawSetup?.minimumAdjustmentCents;
    const hasMinimumAllocation = allocations.some(line => line.id === `${RENTAL_SETUP_SERVICE_ID}:minimum` || line.id === "rental_setup:minimum");
    const gross = allocations.reduce((sum, line) => sum + Number(line.grossCents), 0) + (hasMinimumAllocation ? 0 : cents(minimum) ? minimum : 0);
    const net = allocations.reduce((sum, line) => sum + Number(line.netCents), 0) + (hasMinimumAllocation ? 0 : cents(minimum) ? minimum : 0);
    const tax = allocations.reduce((sum, line) => sum + Number(line.taxCents), 0);
    if (!valid || gross !== setup.feeCents || net + tax > visit.line_total_cents) return lines;
    const projected = allocations.map(line => ({
      id: String(line.id), name_snapshot: String(line.description), description_snapshot: null,
      quantity: Number(line.quantity), unit_type_snapshot: "service", unit_price_cents: Number(line.netCents) / Number(line.quantity),
      line_total_cents: Number(line.netCents) + Number(line.taxCents),
      tax_provider_metadata: { serviceId: RENTAL_SETUP_SERVICE_ID, productId: String(line.productId) },
    }));
    if (!hasMinimumAllocation && cents(minimum) && minimum > 0) projected.push({ id: `${RENTAL_SETUP_SERVICE_ID}:minimum`, name_snapshot: "Setup minimum adjustment", description_snapshot: null, quantity: 1, unit_type_snapshot: "service", unit_price_cents: minimum, line_total_cents: minimum, tax_provider_metadata: { serviceId: RENTAL_SETUP_SERVICE_ID, productId: "" } });
    const total = projected.reduce((sum, line) => sum + line.line_total_cents, 0);
    if (total > visit.line_total_cents) return lines;
    return [{ ...visit, unit_price_cents: visit.unit_price_cents - total, line_total_cents: visit.line_total_cents - total }, ...projected];
  }

  const snapshot = rawSnapshot;
  const taxLine = Array.isArray(snapshot?.lines)
    ? snapshot.lines.map(record).find(line => line?.id === RENTAL_SETUP_SERVICE_ID)
    : undefined;
  const tax = taxLine?.taxCents;
  if (!cents(tax) || tax > invoice.tax_total_cents || taxLine?.amountCents !== setup.feeCents) return lines;
  const base = setup.feeCents - (record(snapshot?.settings)?.displayMode === "inclusive" ? tax : 0);
  if (base < 0 || base > visit.unit_price_cents || base + tax > visit.line_total_cents) return lines;
  return [
    { ...visit, unit_price_cents: visit.unit_price_cents - base, line_total_cents: visit.line_total_cents - base - tax },
    {
      id: RENTAL_SETUP_SERVICE_ID, name_snapshot: setup.name, description_snapshot: setup.description,
      quantity: 1, unit_type_snapshot: "service", unit_price_cents: base, line_total_cents: base + tax,
      tax_provider_metadata: { serviceId: RENTAL_SETUP_SERVICE_ID },
    },
  ];
}
