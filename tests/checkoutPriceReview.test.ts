import test from "node:test";
import assert from "node:assert/strict";
import {checkoutPriceReviewNotice,type CustomerPriceAmounts} from "../lib/checkoutPriceReview";

const original:CustomerPriceAmounts={subtotalCents:9000,discountCents:0,deliveryFeeCents:0,taxCents:0,totalCents:9000,depositCents:4500,remainingBalanceCents:4500,setupFeeCents:0};

test("first authoritative quote does not mistake an unknown deposit for a price change",()=>{
 const notice=checkoutPriceReviewNotice({next:original,preliminaryPackage:{rentalSubtotalCents:9000,addonSubtotalCents:0,discountCents:0,setupFeeCents:0,totalCents:9000}});
 assert.match(notice,/Final pricing is ready/);
 assert.doesNotMatch(notice,/price has changed/);
});

test("offsetting component changes require review even when the total is unchanged",()=>{
 const next={...original,subtotalCents:10000,discountCents:1000};
 assert.match(checkoutPriceReviewNotice({next,previousAuthoritative:original}),/price has changed/);
 assert.match(checkoutPriceReviewNotice({next,preliminaryPackage:{rentalSubtotalCents:9000,addonSubtotalCents:0,discountCents:0,setupFeeCents:0,totalCents:9000}}),/price has changed/);
});

test("direct rental deposit changes still require review",()=>{
 const next={...original,depositCents:4000,remainingBalanceCents:5000};
 assert.match(checkoutPriceReviewNotice({next,preliminaryDirect:original}),/price has changed/);
});

test("checkout presents the authoritative amount on a single payment action",async()=>{
 const {readFile}=await import("node:fs/promises");
 const client=await readFile(new URL("../components/PartyRentalBookingClient.tsx",import.meta.url),"utf8");
 assert.doesNotMatch(client,/Review final pricing/);
 assert.match(client,/Pay \u0024\{money\(updatedQuote\.depositCents\)\} & Reserve Now/);
 assert.match(client,/disabled=\{!updatedQuote\|\|!automaticQuote\.quote/);
 assert.match(client,/action:"quote"/);assert.match(client,/action:"submit"/);
});
