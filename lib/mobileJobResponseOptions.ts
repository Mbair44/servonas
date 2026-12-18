export function includeMobileCompletionCharge(query: URLSearchParams) {
  return query.get("completionCharge") === "1";
}

export function mobileCompletionChargeField(requested: boolean, available: boolean) {
  return requested ? { completionChargeAvailable: available } : {};
}

export function mobileJobDetailForClient<T extends { payment: unknown; rentalSetup?: unknown }>(
  query: URLSearchParams,
  data: T,
) {
  if (query.get("electrical") === "1" || query.get("manifest") === "1" || query.get("payment") === "1" || includeMobileCompletionCharge(query)) {
    return data;
  }
  // Earlier TestFlight builds strictly validate the original job response.
  const { payment, rentalSetup, ...legacy } = data;
  return legacy;
}
