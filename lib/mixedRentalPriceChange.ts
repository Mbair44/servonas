export type MixedRentalPriceSnapshot={
 selection:string;
 context:string;
 stage:"cart_estimate";
 totalCents:number;
};

/** Show repricing only when the same cart is compared at the same estimate stage and context. */
export function isCustomerRelevantPriceChange(previous:MixedRentalPriceSnapshot|null,next:MixedRentalPriceSnapshot){
 return Boolean(previous&&previous.stage===next.stage&&previous.selection===next.selection&&previous.context===next.context&&previous.totalCents!==next.totalCents);
}
