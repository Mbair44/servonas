import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {mobileRentalBookingRequestSchema} from "../packages/shared/src/index.ts";

const id="00000000-0000-4000-8000-000000000001",customer="00000000-0000-4000-8000-000000000002",item="00000000-0000-4000-8000-000000000003";
const request={idempotencyKey:id,rentalDate:"2030-06-15",customer:{existingCustomerId:customer},delivery:{address:"1 Main Street",city:"Mesa",zip:"85201"},items:[{inventoryItemId:item,quantity:1}]};

test("mobile rental booking contract requires a stable idempotency key and a customer",()=>{
 assert.equal(mobileRentalBookingRequestSchema.safeParse(request).success,true);
 assert.equal(mobileRentalBookingRequestSchema.safeParse({...request,idempotencyKey:"not-a-key"}).success,false);
 assert.equal(mobileRentalBookingRequestSchema.safeParse({...request,customer:{}}).success,false);
});

test("mobile booking route reuses locked reservation, tenant entitlement, and job creation services",async()=>{
 const route=await readFile(new URL("../app/api/v1/mobile/businesses/[businessId]/bookings/rental/route.ts",import.meta.url),"utf8");
 for(const marker of ["createMobileAuthorizationContext","requireMobileWorkspace","canManageCustomers","claimManualBookingAllowance","finalizeManualBookingAllowance","create_assisted_unpaid_booking_v1","ensureRentalBookingJob","p_request_key","p_business_id","business.industry_profile!==\"party_rental\""])assert.ok(route.includes(marker),marker);
 assert.match(route,/\.eq\("business_id",businessId\)/);
 assert.match(route,/unitPriceCents:line\.unitPriceCents/);
 assert.doesNotMatch(route,/createRentalDepositPaymentRequest|sendRentalBookingConfirmationSms|stripe\./);
});

test("mobile booking route holds pricing, availability, and duplicate submissions on the server",async()=>{
 const [route,migration]=await Promise.all([readFile(new URL("../app/api/v1/mobile/businesses/[businessId]/bookings/rental/route.ts",import.meta.url),"utf8"),readFile(new URL("../supabase/migrations/20260929000100_assisted_multi_item_booking.sql",import.meta.url),"utf8")]);
 assert.match(route,/quote\.lines\.map/);assert.match(route,/quantity:line\.quantity/);assert.match(route,/MobileApiError\("CONFLICT"/);
 assert.match(route,/Review a rental quote before submitting/);
 assert.doesNotMatch(route,/\.rpc\("create_assisted_rental_booking",/);
 assert.match(migration,/p_request_key/);assert.match(migration,/pg_advisory_xact_lock/);assert.match(migration,/booking_items/);
});

test("v2 mobile booking revalidates the authoritative quote before invoking the versioned RPC",async()=>{
 const route=await readFile(new URL("../app/api/v1/mobile/businesses/[businessId]/bookings/rental/route.ts",import.meta.url),"utf8");
 for(const marker of ["previewMobileRentalQuote","mobileRentalQuoteFingerprint","reviewedQuoteFingerprint","create_assisted_unpaid_booking_v1","PRECONDITION_FAILED","quoteFingerprint:fingerprint","quote:finalQuote.quote"])assert.ok(route.includes(marker),marker);
 assert.match(route,/p_mobile_quote:finalQuote.bundle\?null:details/);assert.match(route,/p_creation_mode:"create_only"/);assert.match(route,/claimManualBookingAllowance/);
});

test("typed mobile booking client reuses the shared booking path and parser",async()=>{
 const client=await readFile(new URL("../apps/mobile/lib/api.ts",import.meta.url),"utf8");
 assert.match(client,/mobileRentalBooking\(businessId:string,input:MobileRentalBookingRequest\)/);assert.match(client,/mobileApiPaths\.rentalBooking/);assert.match(client,/mobileRentalBookingResponseSchema/);
});
