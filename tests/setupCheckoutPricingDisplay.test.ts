import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {authoritativeQuoteFailureMessage,isDeliveryQuoteFailure} from "../lib/deliveryQuote.ts";

const client = fs.readFileSync("components/PartyRentalBookingClient.tsx", "utf8");
const checkout = fs.readFileSync("app/api/checkout/route.ts", "utf8");
const quote = fs.readFileSync("app/api/public-booking/[businessSlug]/setup-service/quote/route.ts", "utf8");

test("checkout exposes setup pricing and server-derived quote totals", () => {
  assert.match(client, /BookingFinalQuote=\{expiresAt:number;quoteToken\?:string;subtotalCents:number;discountCents:number;deliveryFeeCents:number;taxCents:number;totalCents:number/);
  assert.match(client, /confirmedTotal|updatedQuote/);
  // Setup selection is now part of the authorized setup-service contract; the server gate still controls eligibility.
  assert.match(client, /name="setupSelected"/);
  assert.match(client, /enabled:false,name:"Setup and teardown"/);
  assert.match(checkout, /SETUP_SERVICE_CHECKOUT_ENABLED/);
  assert.doesNotMatch(client, /base:\{totalCents/);
  assert.doesNotMatch(quote, /base\.totalCents/);
});

test("individual checkout rejects setup selections while the release gate is disabled", () => {
  assert.match(checkout, /SETUP_SERVICE_CHECKOUT_ENABLED/);
  assert.match(checkout, /Per-product setup selection is unavailable/);
});

test("disabled setup never renders a zero-dollar setup summary", () => {
  assert.match(client, /setupSelectionActive&&activeSetupFee>0&&<div className="summary-line"><span>\{setupService\.name\}<\/span><strong>\{money\(activeSetupFee\)\}/);
  assert.doesNotMatch(client, /money\(total\+\(setupSelected\?setupFeeCents:0\)\)/);
});

test("mixed checkout maps address verification failures to customer-safe text", () => {
  const addressError=new Error("destination_address_unverified");
  assert.equal(isDeliveryQuoteFailure(addressError),true);
  assert.match(authoritativeQuoteFailureMessage(addressError),/couldn't verify that delivery address/i);
  const setupError=new Error("Setup pricing could not be verified.");
  assert.equal(isDeliveryQuoteFailure(setupError),false);
  assert.match(authoritativeQuoteFailureMessage(setupError),/final price/i);
});
