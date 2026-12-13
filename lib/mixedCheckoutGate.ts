/** Server-only release gate for the public mixed-package checkout.
 * Keep this disabled unless the full-schema and connected-payment checks have
 * been completed for the tenant. Client state must never be the authority. */
function tenantAllowList(value: string | undefined): string[] | undefined {
  if (!value) return undefined;
  const raw = value.trim();
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((entry): entry is string => typeof entry === "string").map(entry => entry.trim()).filter(Boolean);
  } catch {
    // Backward-compatible comma-separated environment values remain supported.
  }
  return raw.replace(/^\[|\]$/g, "").split(",").map(value => value.trim().replace(/^['\"]|['\"]$/g, "")).filter(Boolean);
}

export function mixedPackageCheckoutEnabled(businessId?: string): boolean {
  if (process.env.MIXED_PACKAGE_CHECKOUT_ENABLED !== "true") return false;
  const allow = tenantAllowList(process.env.MIXED_PACKAGE_CHECKOUT_BUSINESS_IDS);
  return !allow?.length || (!!businessId && allow.includes(businessId));
}

/** Standalone furniture-package release gate; never enables mixed checkout. */
export function standalonePackageCheckoutEnabled(businessId?: string): boolean {
  if (process.env.STANDALONE_PACKAGE_CHECKOUT_ENABLED !== "true") return false;
  const allow = tenantAllowList(process.env.STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS);
  return !allow?.length || (!!businessId && allow.includes(businessId));
}

export const mixedPackageCheckoutDisabledMessage =
  "Online checkout for packages is not available yet. Contact the rental business to complete this booking.";

export function packageCheckoutAuthorization(input:{packageCount:number;rentalCount:number;addonCount:number;mixedCheckoutEnabled:boolean;standalonePackageCheckoutEnabled:boolean}){
  const standalone=input.packageCount>0&&input.rentalCount===0&&input.addonCount===0&&input.standalonePackageCheckoutEnabled;
  const mixed=input.packageCount>0&&input.mixedCheckoutEnabled;
  return standalone||mixed
    ? {allowed:true as const,message:""}
    : {allowed:false as const,message:mixedPackageCheckoutDisabledMessage};
}
