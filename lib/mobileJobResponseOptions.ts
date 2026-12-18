export function includeMobileCompletionCharge(query: URLSearchParams) {
  return query.get("completionCharge") === "1";
}

export function mobileCompletionChargeField(requested: boolean, available: boolean) {
  return requested ? { completionChargeAvailable: available } : {};
}
