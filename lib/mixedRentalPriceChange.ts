export type MixedRentalPriceSnapshot={selection:string;totalCents:number};

/** Compare the customer-facing cart total only when the rental selection is unchanged. */
export function isCustomerRelevantPriceChange(previous:MixedRentalPriceSnapshot|null,next:MixedRentalPriceSnapshot){
 return Boolean(previous&&previous.selection===next.selection&&previous.totalCents!==next.totalCents);
}
