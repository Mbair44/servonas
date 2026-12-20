import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  mobileRentalAvailabilityPreviewRequestSchema,
  mobileRentalAvailabilityPreviewResponseSchema,
  mobileRentalQuotePreviewRequestSchema,
  mobileRentalQuotePreviewResponseSchema,
} from "../packages/shared/src/index.ts";

const businessId="00000000-0000-4000-8000-000000000001",itemId="00000000-0000-4000-8000-000000000002",addonId="00000000-0000-4000-8000-000000000003";
const schedule={eventDate:"2027-01-10",eventStartTime:"10:00",pickupDate:"2027-01-10",pickupTime:"14:00"};
const workspace={id:businessId,displayName:"Tenant",membershipRole:"owner",technicianEligible:false,availableCapabilities:[]};

test("rental preview contracts strictly validate schedule, quantities, pricing response, and null delivery",()=>{
 const availability=mobileRentalAvailabilityPreviewRequestSchema.parse({items:[{inventoryItemId:itemId,quantity:2}],schedule});
 assert.equal(availability.items[0].quantity,2);
 assert.throws(()=>mobileRentalAvailabilityPreviewRequestSchema.parse({items:[{inventoryItemId:itemId,quantity:0}],schedule}));
 const quote=mobileRentalQuotePreviewRequestSchema.parse({items:[{inventoryItemId:itemId,quantity:1}],addons:[{addonId,quantity:1}],schedule,delivery:{address:{line1:"1 Main",city:"Phoenix",state:"AZ",postalCode:"85001",country:"US"}}});
 assert.equal(quote.addons[0].addonId,addonId);
 const availabilityData={workspace,timezone:"America/Phoenix",available:true,conflicts:[],availability:[{inventoryItemId:itemId,requestedQuantity:1,availableQuantity:2}]};
 mobileRentalAvailabilityPreviewResponseSchema.parse({requestId:"00000000-0000-4000-8000-000000000004",data:availabilityData});
 mobileRentalQuotePreviewResponseSchema.parse({requestId:"00000000-0000-4000-8000-000000000004",data:{workspace,quoteFingerprint:"a".repeat(64),timezone:"America/Phoenix",availability:{available:true,conflicts:[],availability:availabilityData.availability},lines:[{inventoryItemId:itemId,name:"Castle",quantity:1,unitPriceCents:1000,amountCents:1000}],addons:[],subtotalCents:1000,discountCents:0,deliveryFeeCents:0,taxCents:80,totalCents:1080,depositCents:270,balanceDueCents:810,taxDisplayMode:"exclusive",delivery:null}});
});

test("preview orchestration reuses authoritative read-only availability, delivery, tax, and pricing services",()=>{
 const source=readFileSync(new URL("../lib/mobileRentalPreview.ts",import.meta.url),"utf8");
 for(const token of ["booking_inventory_reservations","booking_amendment_inventory_holds","rental_listing_inventory_requirements","booking_blackouts","blocked_dates","sharedInventoryCartConflict","quoteBusinessDeliveryReadOnly","loadAutomaticTaxPreviewConfiguration","quoteRental","validateRentalPromo"])assert.match(source,new RegExp(token));
 assert.doesNotMatch(source,/\.insert\(|\.upsert\(|\.delete\(|claimManualBookingAllowance|paymentIntents|charges\.create/);
 assert.match(source,/\.eq\("business_id",businessId\)/);
});

test("mobile routes enforce office workspace authorization and validate contract responses",()=>{
 const availabilityRoute=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/rental-availability-preview/route.ts",import.meta.url),"utf8");
 const quoteRoute=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/rental-quote-preview/route.ts",import.meta.url),"utf8");
 assert.match(availabilityRoute,/createMobileAuthorizationContext/);assert.match(availabilityRoute,/requireMobileMessagingWorkspace/);assert.match(availabilityRoute,/mobileRentalAvailabilityPreviewDataSchema\.parse/);
 assert.match(quoteRoute,/createMobileAuthorizationContext/);assert.match(quoteRoute,/canManageCustomers/);assert.match(quoteRoute,/mobileRentalQuotePreviewDataSchema\.parse/);
});

test("mobile quote route preserves actionable delivery and tax failures",()=>{
 const route=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/rental-quote-preview/route.ts",import.meta.url),"utf8");
 assert.match(route,/deliveryQuoteMessage/);
 assert.match(route,/AutomaticTaxPreviewError/);
 assert.match(route,/destination_address_unverified/);
 assert.match(route,/error\.message/);
 assert.match(route,/conflict\?"CONFLICT":"SERVICE_UNAVAILABLE"/);
});

test("typed mobile clients use shared paths, request schemas, and response parsing",()=>{
 const client=readFileSync(new URL("../apps/mobile/lib/api.ts",import.meta.url),"utf8");
 assert.match(client,/mobileRentalAvailabilityPreview\(businessId:string,input:MobileRentalAvailabilityPreviewRequest\)/);assert.match(client,/mobileApiPaths\.rentalAvailabilityPreview/);assert.match(client,/mobileRentalAvailabilityPreviewResponseSchema/);
 assert.match(client,/mobileRentalQuotePreview\(businessId:string,input:MobileRentalQuotePreviewRequest\)/);assert.match(client,/mobileApiPaths\.rentalQuotePreview/);assert.match(client,/mobileRentalQuotePreviewResponseSchema/);
});

test("mobile assisted package previews use the canonical package resolver and allocated package cents",()=>{
 const preview=readFileSync(new URL("../lib/mobileRentalPreview.ts",import.meta.url),"utf8");
 const submit=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/bookings/rental/route.ts",import.meta.url),"utf8");
 const catalog=readFileSync(new URL("../lib/mobileBookingCatalog.ts",import.meta.url),"utf8");
 assert.match(preview,/loadPublicRentalPackages/);assert.match(preview,/allocateBundleRevenue/);assert.match(preview,/bundleId/);
 assert.match(submit,/create_assisted_booking_with_confirmation_origin/);assert.match(submit,/p_creation_mode:"create_only"/);assert.match(submit,/bundleSnapshot/);
 assert.match(catalog,/packages/);
});
