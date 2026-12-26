import test from "node:test";
import assert from "node:assert/strict";
import {planPackageAmendment,finalizePackageAmendment} from "../lib/bookingManage/packageAmendmentPlan";
import {authorizationCurrent,authorizationAcceptedCurrent,AUTH_TERMS_VERSION} from "../lib/bookingManage/paymentAuthorizationPolicy";

// Synthetic unit prices and tax response reproduce the owner-specified final
// totals. They are not a live quote or a representation of historical prices.
test("synthetic Booking 182 amendment preserves deposit and reconciles final quantities",()=>{
 const saved={subtotalCents:10000,discountCents:3000,taxCents:0,totalCents:7000,
  deliveryCents:0,paidCents:2085,refundedCents:0};
 const originalQuantities={table:2,chair:16,heater:0};
 const plan=planPackageAmendment({saved,discount:{basisPoints:3000,authorization:"synthetic-owner-approved"},additions:[
  {inventoryItemId:"table",quantity:1,unitPriceCents:1000},
  {inventoryItemId:"chair",quantity:4,unitPriceCents:250},
  {inventoryItemId:"heater",quantity:1,unitPriceCents:1214},
 ]});
 const quantities={...originalQuantities};
 for(const line of plan.lines) quantities[line.inventoryItemId as keyof typeof quantities]+=line.quantity;
 assert.deepEqual(quantities,{table:3,chair:20,heater:1});
 const revised=finalizePackageAmendment({saved,plan,taxLines:[
  {id:"table",taxCents:240},{id:"chair",taxCents:240},{id:"heater",taxCents:288},
 ]});
 assert.deepEqual(revised,{subtotalCents:13214,discountCents:3964,taxCents:768,totalCents:10018,
  balanceDueCents:7933,overpaymentCents:0,additionalTaxCents:768});
 assert.equal(saved.paidCents,2085);
});

test("synthetic Booking 182 outstanding authorization is neither accepted nor a payment failure",()=>{
 const booking={updated_at:"2030-01-01T00:00:00Z",customer_id:"synthetic-customer",total_cents:10018,
  amount_paid_cents:2085,balance_due_cents:7933,status:"confirmed",payment_reconciliation_status:"clear",
  stripe_customer_id:"synthetic-provider-customer",final_payment_authorized_at:null};
 const request={booking_revision:booking.updated_at,customer_id:booking.customer_id,total_cents:10018,
  paid_cents:2085,amount_cents:7933,currency:"USD",terms_version:AUTH_TERMS_VERSION,
  stripe_customer_id:booking.stripe_customer_id,status:"requested",expires_at:"2030-01-03T00:00:00Z",
  charge_at:"2030-01-04T00:00:00Z"};
 const now=Date.parse("2030-01-02T00:00:00Z");
 assert.equal(authorizationCurrent(request,booking,now),true);
 assert.equal(authorizationAcceptedCurrent(request,booking),false);
 assert.equal(authorizationCurrent({...request,status:"revoked",amount_cents:8691},booking,now),false);
 assert.equal(booking.balance_due_cents,7933);
});
