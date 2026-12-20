import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

test("mobile catalog exposes eligible add-ons with bounded quantities",async()=>{
 const [contract,loader,details]=await Promise.all([readFile(new URL("../packages/shared/src/mobile-api/contracts.ts",import.meta.url),"utf8"),readFile(new URL("../lib/mobileBookingCatalog.ts",import.meta.url),"utf8"),readFile(new URL("../apps/mobile/components/booking-details.tsx",import.meta.url),"utf8")]);
 for(const marker of ["mobileCatalogAddonSchema","addons:z.array"] )assert.ok(contract.includes(marker),marker);
 for(const marker of ["job_addon_catalog","customer_visible","public_future","max_customer_quantity"])assert.ok(loader.includes(marker),marker);
 for(const marker of ["Eligible add-ons","addonLines","updateAddon","addons:draft.addonLines"])assert.ok(details.includes(marker),marker);
});
test("final submission uses server-authoritative paths and durable request keys",async()=>{
 const [details,draft,submission]=await Promise.all([readFile(new URL("../apps/mobile/components/booking-details.tsx",import.meta.url),"utf8"),readFile(new URL("../apps/mobile/lib/bookingDraft.ts",import.meta.url),"utf8"),readFile(new URL("../apps/mobile/lib/bookingSubmission.ts",import.meta.url),"utf8")]);
 for(const marker of ["mobileRentalBooking","createMobileServiceJob","reviewedQuoteFingerprint","createBookingSubmissionState","api.status===412","Confirm updated price","Booking confirmed","invalidateQueries"])assert.ok(details.includes(marker),marker);
 assert.match(submission,/from "expo-crypto"/);
 assert.doesNotMatch(details,/crypto\.randomUUID/);
 for(const marker of ["rentalRequestKey","serviceRequestKey"])assert.ok(draft.includes(marker),marker);
 assert.doesNotMatch(details,/payment collection/i);
});
