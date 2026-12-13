export type PackageCheckoutAmountInputs = {
  displayedTotalCents: number;
  packageCartActive: boolean;
  authoritativeQuoteReady: boolean;
  customerAddonEstimateCents: number;
};

/** The displayed package total already includes its setup estimate. */
export function packageCheckoutDisplayTotal({
  displayedTotalCents,
  packageCartActive,
  authoritativeQuoteReady,
  customerAddonEstimateCents,
}: PackageCheckoutAmountInputs) {
  if (!Number.isSafeInteger(displayedTotalCents) || displayedTotalCents < 0) return Number.NaN;
  if (authoritativeQuoteReady || packageCartActive) return displayedTotalCents;
  return displayedTotalCents + customerAddonEstimateCents;
}

export function packageQuoteSetupFields(enabled: boolean, perProduct: boolean, selectedProductIds: readonly string[], setupSelectedFallback = false) {
  return {
    setupSelected: enabled && (perProduct ? selectedProductIds.length > 0 : setupSelectedFallback),
    setupProductIds: enabled && perProduct ? [...selectedProductIds] : undefined,
  };
}

export function readSetupSelection(value: string | null): string[] {
  try {
    const parsed: unknown = value ? JSON.parse(value) : [];
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is string => typeof id === "string" && /^[\da-f-]{36}$/i.test(id)))];
  } catch {
    return [];
  }
}
