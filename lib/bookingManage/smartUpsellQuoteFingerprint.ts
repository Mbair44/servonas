import {createHash} from "node:crypto";

export type SmartUpsellDisplayedQuote={
 inventoryItemId:string;originalPriceCents:number;discountCents:number;discountedPriceCents:number;
 additionalDeliveryFeeCents:number;taxCents:number;depositCents:number;remainingBalanceIncrementCents:number;
};

/** Bind the customer action to the displayed amounts. The server independently
 * calculates or loads the authoritative quote before comparing this value. */
export function smartUpsellQuoteFingerprint(q:SmartUpsellDisplayedQuote){
 const amounts=[q.originalPriceCents,q.discountCents,q.discountedPriceCents,q.additionalDeliveryFeeCents,
  q.taxCents,q.depositCents,q.remainingBalanceIncrementCents];
 if(!q.inventoryItemId||amounts.some(n=>!Number.isSafeInteger(n)||n<0)||
   q.originalPriceCents-q.discountCents!==q.discountedPriceCents||
   q.discountedPriceCents+q.additionalDeliveryFeeCents+q.taxCents!==q.depositCents+q.remainingBalanceIncrementCents)
  throw new Error("The offer pricing requires review.");
 return createHash("sha256").update(JSON.stringify(["smart-upsell-quote-v1",q.inventoryItemId,...amounts])).digest("hex");
}
