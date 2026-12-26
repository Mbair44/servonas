import {calculateSmartUpsellPrice,type SmartUpsellPriceInput} from "../smartUpsells.ts";

/** Compare a server-requoted offer with its saved customer terms. This is
 * evidence for a future revision-bound proposal, never payment authority. */
export function assessSmartUpsellCompatibility(input:{
 quote:SmartUpsellPriceInput;
 saved:{originalPriceCents:number;discountCents:number;discountedPriceCents:number;
  taxCents:number;additionalDeliveryFeeCents:number;depositCents:number;remainingBalanceIncrementCents:number};
 inventoryAvailable:boolean; bookingRevision:string|null; currentRevision:string|null;
}) {
 const quote=calculateSmartUpsellPrice(input.quote);
 const keys=["originalPriceCents","discountCents","discountedPriceCents","taxCents","additionalDeliveryFeeCents",
  "depositCents","remainingBalanceIncrementCents"] as const;
 const reasons:string[]=[];
 if(keys.some(key=>quote[key]!==input.saved[key]))reasons.push("Offer pricing changed. Request a fresh review.");
 if(!input.inventoryAvailable)reasons.push("Inventory is no longer available.");
 if(!input.bookingRevision||input.bookingRevision!==input.currentRevision)reasons.push("Booking revision changed.");
 if(quote.additionalDeliveryFeeCents!==0)reasons.push("Delivery changes require a separate financial review.");
 return {quote,eligibleForReview:reasons.length===0,reasons,
  checkoutAuthorized:false as const,
  requiredContracts:["Authorized proposal","Customer acceptance bound to the revision",
   "Atomic payment and inventory reconciliation","Fresh balance authorization if required"]};
}
