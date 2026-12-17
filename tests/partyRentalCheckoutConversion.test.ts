import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {createElement} from "react";
import * as React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {CheckoutPriceSummary} from "../components/CheckoutPriceSummary";

const read=(path:string)=>readFile(new URL(`../${path}`,import.meta.url),"utf8");
(globalThis as unknown as {React:typeof React}).React=React;

test("rental checkout makes today's charge, remaining balance, and timing clear",async()=>{
 const source=await read("components/PartyRentalBookingClient.tsx"),summary=await read("components/CheckoutPriceSummary.tsx");
 assert.match(source,/<CheckoutPriceSummary/);
 assert.match(summary,/Due today/);
 assert.match(summary,/Remaining balance/);
 const preliminary=renderToStaticMarkup(createElement(CheckoutPriceSummary,{quotePending:true,onlinePaymentsReady:true,totalCents:9000,depositCents:NaN,remainingBalanceCents:NaN,hasSelectedCustomerAddons:false,customerAddonQuoted:false}));
 const final=renderToStaticMarkup(createElement(CheckoutPriceSummary,{quotePending:false,onlinePaymentsReady:true,totalCents:9000,depositCents:4500,remainingBalanceCents:4500,hasSelectedCustomerAddons:false,customerAddonQuoted:true}));
 assert.match(preliminary,/payment amounts will appear when pricing is confirmed/);
 assert.doesNotMatch(preliminary,/No remaining balance is due/);
 assert.match(final,/Remaining balance <strong>\$45\.00<\/strong>/);
 assert.match(final,/remaining balance is charged after the rental is completed/);
 assert.match(source,/Your payment is shown above/);
 assert.match(source,/Pay \$\{money\(updatedQuote\.depositCents\)\} & Reserve Now/);
 assert.doesNotMatch(source,/BookingTaxReview|setTaxReview|Review your final booking total/);
 assert.match(source,/acceptedTotalCents:updatedQuote\?\.totalCents,acceptedDepositCents:updatedQuote\?\.depositCents/);
 assert.match(source,/authorize the scheduled remaining-balance payment/);
});

test("auto-applied landing offer hides the promo entry and address selection preserves manual edits",async()=>{
 const source=await read("components/PartyRentalBookingClient.tsx");
 assert.match(source,/appliedPromo\?\.automatic\?<div className="promo-code-box promo-code-box-applied checkout-notice success"/);
 assert.match(source,/cityEditedRef\.current=false/);
 assert.match(source,/zipEditedRef\.current=false/);
 assert.match(source,/if\(cityRef\.current\)cityRef\.current\.value=selected\.city/);
 assert.match(source,/if\(zipRef\.current\)zipRef\.current\.value=selected\.postalCode/);
 assert.match(source,/fields\.forEach\(field=>field\.addEventListener\("input",clearSelection\)\)/);
 assert.match(source,/delivery_address_completed/);
});

test("checkout funnel events are idempotent through the existing event ledger",async()=>{
 const [events,route,migration,addonMigration,webhook]=await Promise.all([
  read("lib/bookingFunnel.ts"),read("app/api/public-booking/[businessSlug]/funnel/route.ts"),read("supabase/migrations/20260921000600_expand_checkout_funnel_events.sql"),read("supabase/migrations/20260922000200_add_checkout_addon_funnel_events.sql"),read("app/api/stripe/webhook/route.ts"),
 ]);
 for(const name of ["checkout_addons_viewed","checkout_addons_skipped","checkout_addons_added","reservation_details_viewed","customer_info_completed","delivery_address_completed","terms_accepted","payment_cta_clicked","payment_started","payment_succeeded","booking_confirmed"])assert.match(events,new RegExp(`"${name}"`));
 for(const name of ["checkout_addons_viewed","checkout_addons_skipped","checkout_addons_added","reservation_details_viewed"])assert.match(addonMigration,new RegExp(`'${name}'`));
 assert.match(route,/case "payment_started"/);
 assert.match(migration,/payment_succeeded/);
 assert.match(webhook,/eventKey:`\$\{bookingId\}:payment_succeeded`/);
});
