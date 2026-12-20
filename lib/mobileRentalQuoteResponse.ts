/** Quote responses expose only the availability fields in the mobile contract. */
export function projectMobileQuoteAvailability<T extends {
  available: boolean;
  conflicts: unknown[];
  availability: unknown[];
}>(value: T) {
  return {
    available: value.available,
    conflicts: value.conflicts,
    availability: value.availability,
  };
}
