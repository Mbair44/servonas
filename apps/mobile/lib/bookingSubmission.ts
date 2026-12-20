import { randomUUID } from "expo-crypto";

/** Keep the same secure request ID across retries and exclude overlapping submissions. */
export function createBookingSubmissionState(rentalKey: string | null, serviceKey: string | null) {
  const keys = { rental: rentalKey, service: serviceKey };
  let pending = false;
  return {
    begin() {
      if (pending) return false;
      pending = true;
      return true;
    },
    end() { pending = false; },
    requestKey(kind: "rental" | "service") {
      return keys[kind] ?? (keys[kind] = randomUUID());
    },
  };
}
