export function preserveLinkedBookingFinancialSnapshot<T extends Record<string, unknown>>(payload: T, owned: Record<string, unknown>): T {
  return {
    ...payload,
    subtotal: owned.subtotal,
    tax_amount: owned.tax_amount,
    discount_amount: owned.discount_amount,
    discount_snapshot: owned.discount_snapshot,
    payment_status: owned.payment_status,
  } as T;
}

export function validateLinkedBookingPricingMode(input: { hasLinkedBooking: boolean; pricingMode: string; role: string; reason: string }): string | null {
  if (!input.hasLinkedBooking) return null;
  if (!["keep_original", "new_date", "custom"].includes(input.pricingMode)) return "Choose a valid pricing option.";
  if (input.pricingMode === "custom" && (!(input.role === "owner" || input.role === "admin") || input.reason.trim().length < 3)) {
    return "Custom pricing preview requires an owner/admin and a reason of at least 3 characters.";
  }
  if (input.pricingMode !== "keep_original") return "This pricing option is preview-only. Choose Keep Original Pricing to save the date change; revised financial application is not available yet.";
  return null;
}

export function restoreStoredPaymentStatus(formData: FormData, storedPaymentStatus: unknown): FormData {
  const normalized = new FormData();
  for (const [key, value] of formData.entries()) normalized.append(key, value);
  normalized.set("paymentStatus", String(storedPaymentStatus ?? "unpaid"));
  return normalized;
}
