import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {calculateBookingTax} from "../lib/bookingTax.ts";
import {calculateSmartUpsellPrice} from "../lib/smartUpsells.ts";
import {smartUpsellOfferCanBeginCheckout} from "../lib/smartUpsellCheckout.ts";

const migration=fs.readFileSync("supabase/migrations/20261017000200_smart_upsell_financial_amendments.sql","utf8");
const checkout=fs.readFileSync("lib/smartUpsellCheckout.ts","utf8");
const route=fs.readFileSync("app/api/smart-upsells/[token]/checkout/route.ts","utf8");
const cron=fs.readFileSync("app/api/cron/financial/route.ts","utf8");

test("discounted Smart Upsell deposit and balance reconcile exactly",async()=>{
 const price=calculateSmartUpsellPrice({originalPriceCents:18500,discountBasisPoints:5000,depositBasisPoints:5000,taxCents:760,taxSnapshot:{}});
 assert.equal(price.discountedPriceCents,9250);assert.equal(price.depositCents,4625);assert.equal(price.remainingBalanceIncrementCents,5385);
 assert.equal(price.depositCents+price.remainingBalanceIncrementCents,price.discountedPriceCents+price.taxCents);
 const canonical=await calculateBookingTax({lines:[{id:"item",amountCents:9250,taxable:true}],discountCents:0,
  delivery:{id:"delivery",amountCents:0,taxable:false},settings:{taxEnabled:true,calculationMethod:"manual",
   manualTaxRateBasisPoints:822,displayMode:"exclusive",defaultInvoiceItemTaxable:true},exempt:false,depositPercent:50},
  async()=>{throw Error("No provider expected");});
 assert.equal(canonical.taxCents,760);assert.equal(price.depositCents,canonical.depositCents);
 assert.equal(price.remainingBalanceIncrementCents,canonical.remainingBalanceCents);
});
test("staged amendment deposit calculation remains deterministic",async()=>{
 const {incrementalDepositCents}=await import("../lib/bookingManage/stagedAmendments.ts");
 const input={newTotalCents:10010,taxCents:760,amountPaidCents:1000,depositPercent:50};
 assert.equal(incrementalDepositCents(input),3625);
 assert.equal(incrementalDepositCents({...input,depositPercent:100}),9010);
 assert.equal(incrementalDepositCents({...input,amountPaidCents:9000}),0);
});

test("financial migration preserves historical tax and blocks automatic tax",()=>{
 assert.match(migration,/coalesce\(v_before\.tax_cents,0\)\+v_added_tax/);
 assert.match(migration,/Automatic tax amendments require address-aware tax reconciliation/);
 assert.match(migration,/auth\.role\(\) <> 'service_role'/);
 assert.match(migration,/booking_change_audit/);
});
test("tax-correct reconciliation uses returned booking-item IDs for immutable overrides",()=>{
 const fix=fs.readFileSync("supabase/migrations/20261106000100_fix_smart_upsell_immutable_price_override.sql","utf8");
 assert.match(fix,/add_rental_items_to_booking_tax_correct/);assert.match(fix,/row->>''booking_item_id''/);assert.match(fix,/row->>''id''/);assert.match(fix,/Expected immutable price override implementation was not found/);
});
test("checkout prepares only internally consistent live offers",()=>{
 const base={status:"sent" as const,expires_at:new Date(Date.now()+60_000).toISOString(),discounted_price_cents:9250,additional_delivery_fee_cents:0,tax_cents:0,deposit_cents:4625,remaining_balance_increment_cents:4625};
 assert.equal(smartUpsellOfferCanBeginCheckout(base),true);
 assert.equal(smartUpsellOfferCanBeginCheckout({...base,remaining_balance_increment_cents:4624}),false);
 assert.equal(smartUpsellOfferCanBeginCheckout({...base,status:"accepted"}),false);
});
test("server route uses the revision-bound checkout and verified financial commit",()=>{
 const adapter=fs.readFileSync("lib/bookingManage/smartUpsellRevisionCheckout.ts","utf8");
 const contract=fs.readFileSync("supabase/migrations/20261226172117_jira136_smart_upsell_revision_checkout.sql","utf8");
 const webhook=fs.readFileSync("app/api/stripe/webhook/route.ts","utf8");
 assert.match(route,/prepareRevisionSmartUpsellCheckout/);
 assert.ok(adapter.indexOf("smartUpsellRevisionCheckoutEnabled()")<adapter.indexOf('db.from("smart_upsell_offers")'));
 assert.match(adapter,/stage_smart_upsell_revision/);
 assert.match(adapter,/smart-revision:\$\{staged.amendmentId\}/);
 assert.match(contract,/lock_booking_financial_operations/);
 assert.match(contract,/Verified Smart Upsell checkout required/);
 assert.match(contract,/commit_preserved_package_amendment/);
 assert.match(webhook,/finalize_smart_upsell_revision/);
 assert.match(cron,/scheduledBalancesProcessed=0/);assert.match(cron,/must never initiate an off-session/);
});
