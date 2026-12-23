/** Server-only arithmetic for an explicitly authorized historical percentage discount.
 * Money is integer cents. This planner never authorizes a write or a payment.
 */
export type SavedPackageFinancials = {
  subtotalCents: number; discountCents: number; taxCents: number; totalCents: number;
  deliveryCents: number; paidCents: number; refundedCents: number;
};
export type PackageAddition = { inventoryItemId: string; quantity: number; unitPriceCents: number };
export type HistoricalDiscount = { basisPoints: number; authorization: string };

function money(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid financial amount.");
  return value;
}
function roundedPercent(amount: number, basisPoints: number): number {
  money(amount); money(basisPoints);
  if (basisPoints > 10000) throw new Error("Invalid discount rate.");
  return money(Number((BigInt(amount) * BigInt(basisPoints) + 5000n) / 10000n));
}

export function planPackageAmendment(input: {
  saved: SavedPackageFinancials;
  discount: HistoricalDiscount;
  additions: PackageAddition[];
}) {
  const { saved, discount, additions } = input;
  Object.values(saved).forEach(money);
  if (!discount.authorization || roundedPercent(saved.subtotalCents, discount.basisPoints) !== saved.discountCents)
    throw new Error("The historical discount requires explicit authorization and reconciliation.");
  if (saved.subtotalCents - saved.discountCents + saved.deliveryCents + saved.taxCents !== saved.totalCents)
    throw new Error("The saved booking total requires reconciliation.");
  if (!additions.length || new Set(additions.map(x => x.inventoryItemId)).size !== additions.length)
    throw new Error("Select distinct rental products.");
  const lines = additions.map(line => {
    if (!line.inventoryItemId || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 10000)
      throw new Error("Invalid rental quantity.");
    const grossCents = money(money(line.unitPriceCents) * line.quantity);
    return { ...line, grossCents };
  });
  const grossCents = money(lines.reduce((sum, line) => sum + line.grossCents, 0));
  const discountCents = roundedPercent(grossCents, discount.basisPoints);
  let cumulative = 0, allocated = 0;
  const allocatedLines = lines.map(line => {
    cumulative += line.grossCents;
    const next = grossCents ? Number((BigInt(discountCents) * BigInt(cumulative) * 2n + BigInt(grossCents)) / (2n * BigInt(grossCents))) : 0;
    const lineDiscount = next - allocated; allocated = next;
    return { ...line, discountCents: lineDiscount, netCents: line.grossCents - lineDiscount };
  });
  return { lines: allocatedLines, grossCents, discountCents, netCents: grossCents - discountCents };
}

/** Tax must be supplied by the canonical provider for the discounted additions.
 * Existing accepted tax and package amounts remain unchanged.
 */
export function finalizePackageAmendment(input: {
  saved: SavedPackageFinancials;
  plan: ReturnType<typeof planPackageAmendment>;
  taxLines: Array<{ id: string; taxCents: number }>;
}) {
  const { saved, plan, taxLines } = input;
  if (taxLines.length !== plan.lines.length || new Set(taxLines.map(x => x.id)).size !== taxLines.length ||
      plan.lines.some(line => !taxLines.some(tax => tax.id === line.inventoryItemId)))
    throw new Error("The authoritative tax response is incomplete.");
  const taxCents = money(taxLines.reduce((sum, line) => sum + money(line.taxCents), 0));
  const subtotalCents = money(saved.subtotalCents + plan.grossCents);
  const discountCents = money(saved.discountCents + plan.discountCents);
  const revisedTaxCents = money(saved.taxCents + taxCents);
  const totalCents = money(subtotalCents - discountCents + saved.deliveryCents + revisedTaxCents);
  const netPaidCents = saved.paidCents - saved.refundedCents;
  if (netPaidCents < 0) throw new Error("Payment history requires reconciliation.");
  return { subtotalCents, discountCents, taxCents: revisedTaxCents, totalCents,
    balanceDueCents: Math.max(0, totalCents - netPaidCents),
    overpaymentCents: Math.max(0, netPaidCents - totalCents), additionalTaxCents: taxCents };
}
