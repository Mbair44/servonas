/** Temporary tenant-scoped online package setup restriction. Remove after Stripe Tax is repaired. */
export const PACKAGE_SETUP_UNAVAILABLE_MESSAGE = "Setup and teardown services for this package are temporarily unavailable online. Please contact us for assistance.";

export function packageSetupTemporarilyUnavailable(businessId: string | null | undefined): boolean {
  return businessId === "cb25acc0-3623-4c06-9041-89a88f4ad6ed";
}

export function packageSetupTemporarilyUnavailableForSlug(slug: string): boolean {
  return slug === "copper-state-bounce";
}
