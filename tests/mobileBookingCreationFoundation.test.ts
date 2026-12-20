import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

test("booking creation is office-only and chooses supported booking types",async()=>{
 const [home,wizard,dashboard]=await Promise.all([
  readFile(new URL("../apps/mobile/app/(office)/office/[businessId].tsx",import.meta.url),"utf8"),
  readFile(new URL("../apps/mobile/app/(office)/bookings/[businessId]/new.tsx",import.meta.url),"utf8"),
  readFile(new URL("../apps/mobile/components/dashboard-ui.tsx",import.meta.url),"utf8"),
 ]);
 assert.match(home,/\["owner","admin","manager"\]/);
 assert.match(dashboard,/label="New booking"/);
 assert.match(home,/onCreate=\{\(\)=>router\.push/);
 assert.match(home,/bookings\/\[businessId\]\/new/);
 assert.match(wizard,/bookingTypes\.rental/);assert.match(wizard,/bookingTypes\.service/);
 assert.match(wizard,/kinds\.length===1/);
});
test("booking customer flow uses typed search, creation, addresses, and draft preservation",async()=>{
 const [wizard,draft]=await Promise.all([
  readFile(new URL("../apps/mobile/app/(office)/bookings/[businessId]/new.tsx",import.meta.url),"utf8"),
  readFile(new URL("../apps/mobile/lib/bookingDraft.ts",import.meta.url),"utf8"),
 ]);
 for(const marker of ["mobileCustomers","createMobileCustomer","mobileCustomerAddresses","setTimeout","nextOffset","Possible duplicate","Use existing","Change customer"])assert.ok(wizard.includes(marker),marker);
 for(const marker of ["Map<string,BookingDraft>","businessId","clearBookingDraftForWorkspace"])assert.ok(draft.includes(marker),marker);
 assert.match(wizard,/BookingDetails/);
});
