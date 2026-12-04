export const RENTAL_SETUP_SERVICE_ID = "rental_setup_service";

export type SetupServiceRule = {
  enabled: boolean;
  name: string;
  description: string | null;
  minimumChargeCents: number;
  pricesByCategory: Record<string, number>;
  productOverrides?: Record<string, number | null>;
};

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function cents(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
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
  if (setup.version !== undefined && (setup.version !== 1 ||
      setup.serviceId !== RENTAL_SETUP_SERVICE_ID || setup.eligible !== true || setup.offered !== true)) return null;
  const prices = record(setup.pricesByCategory);
  const overrides = record(setup.productOverrides) ?? {};
  const equipment = eligibleEquipment(setup.quantities, prices ?? {}, overrides);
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
  tax_provider_metadata?: { serviceId?: string } | null;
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

  const snapshot = record(booking.tax_snapshot);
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
