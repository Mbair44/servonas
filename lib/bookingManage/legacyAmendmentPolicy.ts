// Legacy unversioned holds cannot provide the #39/#136 financial guarantees.
export function legacyBookingAmendmentsAllowed(): boolean {
 return false;
}

export function legacyAmendmentUnavailable(): never {
 throw new Error("Please contact the business to review this change through the booking amendment process.");
}
