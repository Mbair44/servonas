export const PACKAGE_SETUP_UNAVAILABLE_MESSAGE = "Setup and teardown services for this package are temporarily unavailable online. Please contact us for assistance.";

/** The persisted tenant setting is authoritative for package eligibility. */
export function packageSetupRestricted(allowPackageSetup: boolean | null | undefined): boolean {
  return allowPackageSetup !== true;
}
