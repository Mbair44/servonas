import test from "node:test";
import assert from "node:assert/strict";
import {smartUpsellQuoteFingerprint} from "./smartUpsellQuoteFingerprint";

const quote={inventoryItemId:"synthetic-item",originalPriceCents:18500,discountCents:9250,
 discountedPriceCents:9250,additionalDeliveryFeeCents:0,taxCents:760,depositCents:4625,remainingBalanceIncrementCents:5385};
test("Smart Upsell acceptance binds identity and all displayed amounts",()=>{
 const fingerprint=smartUpsellQuoteFingerprint(quote);
 assert.equal(fingerprint,smartUpsellQuoteFingerprint({...quote}));
 assert.notEqual(fingerprint,smartUpsellQuoteFingerprint({...quote,inventoryItemId:"other"}));
 assert.notEqual(fingerprint,smartUpsellQuoteFingerprint({...quote,taxCents:761,remainingBalanceIncrementCents:5386}));
 assert.throws(()=>smartUpsellQuoteFingerprint({...quote,remainingBalanceIncrementCents:5384}),/review/);
 assert.throws(()=>smartUpsellQuoteFingerprint({...quote,depositCents:-1}),/review/);
});
