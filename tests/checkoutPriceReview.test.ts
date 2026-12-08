import assert from "node:assert/strict";
import {test} from "node:test";
import {checkoutPriceReviewMessage} from "../lib/checkoutPriceReview.ts";

test("unchanged first review is not presented as a price change",()=>{
 assert.match(checkoutPriceReviewMessage(9000,4500,4500,{totalCents:9000,depositCents:4500,remainingBalanceCents:4500}),/Review your final price/);
 assert.doesNotMatch(checkoutPriceReviewMessage(9000,4500,4500,{totalCents:9001,depositCents:4501,remainingBalanceCents:4500}),/price below/);
});
