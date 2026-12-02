import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

test("booking details use catalog, availability, quote, service preview, and employee APIs",async()=>{
 const [details,draft]=await Promise.all([
  readFile(new URL("../apps/mobile/components/booking-details.tsx",import.meta.url),"utf8"),
  readFile(new URL("../apps/mobile/lib/bookingDraft.ts",import.meta.url),"utf8"),
 ]);
 for(const marker of ["mobileBookingCatalog","mobileRentalAvailabilityPreview","mobileRentalQuotePreview","mobileServiceJobPreview","mobileAssignableEmployees","quoteFingerprint","latest.current","Configured stock","availability checked next"])assert.ok(details.includes(marker),marker);
 for(const marker of ["rentalLines","serviceId","technicianProfileIds","rentalQuote","servicePreview"])assert.ok(draft.includes(marker),marker);
});
test("review is non-submitting and preserves staff service pricing",async()=>{
 const details=await readFile(new URL("../apps/mobile/components/booking-details.tsx",import.meta.url),"utf8");
 for(const marker of ["Staff-entered amounts remain authoritative","Catalog suggestion","Refresh service total","Final confirmation and submission are intentionally unavailable until Phase B3","assignment profile"])assert.ok(details.includes(marker),marker);
 assert.doesNotMatch(details,/mobileRentalBooking\(/);
 assert.doesNotMatch(details,/createMobileServiceJob\(/);
});
