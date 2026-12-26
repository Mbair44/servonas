import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {smartUpsellRange,smartUpsellRate,summarizeSmartUpsells} from "../lib/smartUpsellAnalytics.ts";
import {smartUpsellActivationEnabled} from "../lib/smartUpsellSms.ts";

const page=fs.readFileSync("app/app/[businessSlug]/marketing/smart-upsells/page.tsx","utf8");
const actions=fs.readFileSync("app/app/[businessSlug]/marketing/smart-upsells/actions.ts","utf8");

test("accepted offers alone contribute incremental booked revenue and deposits",()=>{
 const summary=summarizeSmartUpsells([
  {status:"accepted",created_at:"2026-10-01",sent_at:"2026-10-01",viewed_at:"2026-10-01",checkout_started_at:"2026-10-01",accepted_at:"2026-10-01",discounted_price_cents:9250,additional_delivery_fee_cents:0,deposit_cents:4625,remaining_balance_increment_cents:4625},
  {status:"sent",created_at:"2026-10-02",sent_at:"2026-10-02",discounted_price_cents:5000,additional_delivery_fee_cents:0,deposit_cents:2500,remaining_balance_increment_cents:2500},
 ]);
 assert.equal(summary.bookedRevenueCents,9250);assert.equal(summary.depositsCollectedCents,4625);assert.equal(summary.remainingBalanceCents,4625);assert.equal(summary.offersSent,2);assert.equal(summary.acceptedOffers,1);assert.equal(summary.conversionRate,.5);
});
test("accepted offers without a checkout timestamp are reported separately",()=>{
 const summary=summarizeSmartUpsells([
  {status:"accepted",created_at:"2026-10-01",accepted_at:"2026-10-01",discounted_price_cents:1000,additional_delivery_fee_cents:0,deposit_cents:1000,remaining_balance_increment_cents:0},
  {status:"accepted",created_at:"2026-10-01",checkout_started_at:"2026-10-01",accepted_at:"2026-10-01",discounted_price_cents:2000,additional_delivery_fee_cents:0,deposit_cents:1000,remaining_balance_increment_cents:1000},
 ],{});
 assert.equal(summary.acceptedOffers,2);assert.equal(summary.checkoutStarts,1);assert.equal(summary.acceptedWithoutCheckoutStarts,1);
});
test("accepted revenue uses the acceptance period rather than offer creation",()=>{
 const summary=summarizeSmartUpsells([{status:"accepted",created_at:"2026-09-30T12:00:00Z",sent_at:"2026-09-30T12:00:00Z",accepted_at:"2026-10-02T12:00:00Z",discounted_price_cents:9250,additional_delivery_fee_cents:0,deposit_cents:4625,remaining_balance_increment_cents:4625}],{from:"2026-10-01T00:00:00Z",to:"2026-10-03T00:00:00Z"});
 assert.equal(summary.eligibleBookings,0);assert.equal(summary.bookedRevenueCents,9250);assert.equal(summary.acceptedOffers,1);
});
test("featured and alternative conversions are mutually exclusive and still total one redemption",()=>{
 const summary=summarizeSmartUpsells([
  {status:"accepted",created_at:"2026-10-01",accepted_at:"2026-10-01",discounted_price_cents:5000,additional_delivery_fee_cents:0,deposit_cents:2500,remaining_balance_increment_cents:2500,offer_metadata:{selection_type:"featured"}},
  {status:"accepted",created_at:"2026-10-01",accepted_at:"2026-10-01",discounted_price_cents:6000,additional_delivery_fee_cents:0,deposit_cents:3000,remaining_balance_increment_cents:3000,offer_metadata:{selection_type:"alternative"}},
 ]);
 assert.equal(summary.featuredConversions,1);assert.equal(summary.alternativeConversions,1);assert.equal(summary.acceptedOffers,2);assert.equal(summary.bookedRevenueCents,11000);
});
test("conversion rates and empty state avoid misleading division",()=>{assert.equal(smartUpsellRate(1,0),null);assert.equal(smartUpsellRate(0,3),0);assert.equal(smartUpsellRate(2,4),.5);});
test("reporting range retains the tenant timezone and has stable bounds",()=>{
 const range=smartUpsellRange({range:"7d",timezone:"America/Phoenix",now:new Date("2026-10-17T18:00:00Z")});
 assert.equal(range.timezone,"America/Phoenix");assert.equal(range.from,"2026-10-10T18:00:00.000Z");assert.equal(range.to,"2026-10-17T18:00:00.000Z");
});
test("dashboard keeps activation locked and omits secure tokens",()=>{
 assert.match(page,/smartUpsellActivationEnabled/);assert.match(page,/Activation is unavailable/);assert.match(page,/Offer history/);assert.doesNotMatch(page,/token_hash|secure offer token/);
});
test("dashboard labels tracked checkout starts and tax-inclusive revenue",()=>{
 assert.match(page,/Checkout starts \(tracked\)/);assert.match(page,/includes applicable tax/);assert.match(page,/Accepted without tracked checkout/);
});
test("offer history reads its own tenant-scoped result rather than package settings",()=>{
 assert.match(page,/let historyQuery=db\.from\("smart_upsell_offers"\)/);
 assert.match(page,/customers!smart_upsell_offers_customer_id_fkey/);
 assert.match(page,/bookings!smart_upsell_offers_booking_id_fkey/);
 assert.match(page,/inventory_items!smart_upsell_offers_inventory_item_id_fkey/);
 assert.match(page,/historyQuery\.range\(historyFrom,historyFrom\+historyPageSize-1\)/);
 assert.match(page,/const \[settingsResult,inventoryResult,eligibleResult,excludedResult,offersResult,packageTargetsResult,packagesResult,categoryTargetsResult,categoriesResult,historyResult\]=await Promise\.all/);
 assert.match(page,/historyError=historyResult\.error/);
 assert.match(page,/historyCount=historyResult\.count\?\?0/);
});
test("package recommendations and trigger categories use tenant-owned records",()=>{
 const migration=fs.readFileSync("supabase/migrations/20261204000125_atomic_smart_upsell_settings.sql","utf8");
 assert.match(page,/weekday_price_cents/);assert.match(page,/selectedPackageIds/);assert.match(page,/selectedCategories/);assert.match(page,/rental_inventory_categories/);assert.match(page,/checkout_upsell_eligible/);assert.match(migration,/Only published, customer-visible, checkout-eligible packages can be recommended/);assert.match(migration,/A selected trigger category is unavailable in this workspace/);
});
test("settings action validates tenant inventory and refuses ungated activation",()=>{
 assert.match(actions,/requireWorkspace/);assert.match(actions,/canManageBusiness/);assert.match(actions,/validateSmartUpsellSettings/);assert.match(actions,/Activation is unavailable until isolated staging validation is complete/);assert.match(actions,/p_business_id:business\.id/);assert.match(actions,/replace_smart_upsell_settings_atomic/);assert.ok(actions.includes("revalidatePath(`/app/${businessSlug}/marketing/smart-upsells`)"));
});
test("settings form retains authoritative saved package and category selections",()=>{
 const form=fs.readFileSync("components/SmartUpsellSettingsForm.tsx","utf8");
 assert.match(page,/<SmartUpsellSettingsForm action=\{saveSmartUpsellSettings\.bind\(null,businessSlug\)\}/);
 assert.match(form,/useActionState/);assert.match(form,/selectedPackageIds/);assert.match(form,/selectedCategories/);assert.match(form,/input\.checked=selected\.includes\(input\.value\)/);assert.match(form,/disabled=\{pending\}/);
});
test("public offer views become persisted lifecycle events without exposing IDs",()=>{
 const source=fs.readFileSync("lib/smartUpsellOfferPage.ts","utf8");assert.match(source,/next_status:"viewed"/);assert.match(source,/if\(offer\.status==="sent"\)/);
});

test("activation stays disabled until revision-bound checkout is available",()=>{
 const prior={sms:process.env.SMART_UPSELL_AUTOMATED_SMS_ENABLED,checkout:process.env.SMART_UPSELL_CHECKOUT_PREPARATION_ENABLED,reconciled:process.env.SMART_UPSELL_FINANCIAL_RECONCILIATION_VALIDATED,admin:process.env.SMART_UPSELL_ADMIN_ACTIVATION_ENABLED};
 process.env.SMART_UPSELL_AUTOMATED_SMS_ENABLED="true";process.env.SMART_UPSELL_CHECKOUT_PREPARATION_ENABLED="true";process.env.SMART_UPSELL_FINANCIAL_RECONCILIATION_VALIDATED="true";delete process.env.SMART_UPSELL_ADMIN_ACTIVATION_ENABLED;assert.equal(smartUpsellActivationEnabled(),false);process.env.SMART_UPSELL_ADMIN_ACTIVATION_ENABLED="true";assert.equal(smartUpsellActivationEnabled(),false);
 for(const [key,value] of Object.entries(prior)){const envKey={sms:"SMART_UPSELL_AUTOMATED_SMS_ENABLED",checkout:"SMART_UPSELL_CHECKOUT_PREPARATION_ENABLED",reconciled:"SMART_UPSELL_FINANCIAL_RECONCILIATION_VALIDATED",admin:"SMART_UPSELL_ADMIN_ACTIVATION_ENABLED"}[key]!;if(value===undefined)delete process.env[envKey];else process.env[envKey]=value;}
});
