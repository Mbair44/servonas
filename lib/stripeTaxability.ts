/** Supported Stripe reasons, deliberately excluding not_collecting and not_supported. */
const supportedZeroTaxReasons = new Set([
  "customer_exempt",
  "not_subject_to_tax",
  "portion_product_exempt",
  "portion_reduced_rated",
  "portion_standard_rated",
  "product_exempt",
  "product_exempt_holiday",
  "proportionally_rated",
  "reduced_rated",
  "reverse_charge",
  "standard_rated",
  "taxable_basis_reduced",
  "zero_rated",
]);

export function hasSupportedZeroTaxReasons(reasons: unknown[]): boolean {
  return reasons.length > 0 && reasons.every(
    (reason) => typeof reason === "string" && supportedZeroTaxReasons.has(reason),
  );
}

export function assertStripeZeroTaxReason(input: {
  taxCents: number;
  reasons: unknown[];
  context: "booking" | "invoice";
}): void {
  if (input.taxCents === 0 && !hasSupportedZeroTaxReasons(input.reasons)) {
    throw new Error(`Stripe returned zero ${input.context} tax without a supported non-taxable or exemption reason.`);
  }
}
