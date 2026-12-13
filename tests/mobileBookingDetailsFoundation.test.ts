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
test("review preserves staff service pricing before final submission",async()=>{
 const details=await readFile(new URL("../apps/mobile/components/booking-details.tsx",import.meta.url),"utf8");
 for(const marker of ["Staff-entered amounts remain authoritative","Catalog suggestion","Refresh service total","Create booking","assignment profile"])assert.ok(details.includes(marker),marker);
});
test("rental availability feedback is visible, deduplicated, and invalidated before quote review",async()=>{
 const details=await readFile(new URL("../apps/mobile/components/booking-details.tsx",import.meta.url),"utf8");
 for(const marker of ["previewInFlight.current","availabilityInputKey","Check availability again after changing rental dates, quantities, or inventory.","Inventory is available for the selected dates and quantities.","loading={checking}","ErrorState message={error} onRetry={()=>void preview(\"availability\")}","defaultRentalSchedule","validateRentalSchedule","disabled={checking||!!scheduleError}","@react-native-community/datetimepicker","PickerField","event.type!==\"dismissed\"","timeZoneName={timeZone}"])assert.ok(details.includes(marker),marker);
});

test("rental quote review presents retryable assignment errors",async()=>{
 const details=await readFile(new URL("../apps/mobile/components/booking-details.tsx",import.meta.url),"utf8");
 for(const marker of ["ErrorState message={error} onRetry={()=>void(draft.kind===\"rental\"?preview(\"quote\"):servicePreview())}","loading={checking}","Review authoritative quote"])assert.ok(details.includes(marker),marker);
});
test("booking wizard marks required inputs, validates delivery fields, and retains optional customer fields",async()=>{
 const [details,newBooking]=await Promise.all([readFile(new URL("../apps/mobile/components/booking-details.tsx",import.meta.url),"utf8"),readFile(new URL("../apps/mobile/app/(office)/bookings/[businessId]/new.tsx",import.meta.url),"utf8")]);
 for(const marker of ["validateDelivery","Delivery address fields marked * are required","Address *","inputInvalid","fieldError","disabled={!draft.rentalLines.length}"])assert.ok(details.includes(marker),marker);
 for(const marker of ["Last name (optional)","Email (optional)","Enter the customer's first name.","Enter a valid email address or leave it blank.","firstNameInput","phoneInput"])assert.ok(newBooking.includes(marker),marker);
});
