/** Server-only release gate for the public mixed-package checkout.
 * Keep this disabled unless the full-schema and connected-payment checks have
 * been completed for the tenant. Client state must never be the authority. */
export function mixedPackageCheckoutEnabled(businessId?: string): boolean {
  if (process.env.MIXED_PACKAGE_CHECKOUT_ENABLED !== "true") return false;
  const allow = process.env.MIXED_PACKAGE_CHECKOUT_BUSINESS_IDS?.split(",").map(v => v.trim()).filter(Boolean);
  return !allow?.length || (!!businessId && allow.includes(businessId));
}

/** Standalone furniture-package release gate; never enables mixed checkout. */
export function standalonePackageCheckoutEnabled(businessId?: string): boolean {
  if (process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED !== "true") return false;
  const allow = process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS?.split(",").map(v => v.trim()).filter(Boolean);
  return !allow?.length || (!!businessId && allow.includes(businessId));
}

export const mixedPackageCheckoutDisabledMessage =
  "Online checkout for packages is not available yet. Contact the rental business to complete this booking.";
