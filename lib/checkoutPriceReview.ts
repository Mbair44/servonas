export type CustomerPriceAmounts = {
  subtotalCents:number;
  discountCents:number;
  deliveryFeeCents:number;
  taxCents:number;
  totalCents:number;
  depositCents:number;
  remainingBalanceCents:number;
  setupFeeCents?:number;
};

export type PreliminaryPackageAmounts = {
  rentalSubtotalCents:number;
  addonSubtotalCents:number;
  discountCents:number;
  setupFeeCents:number;
  totalCents:number;
};

/** A first authoritative quote fills in unknown tax, delivery and deposit values. */
export function checkoutPriceReviewNotice(input:{
  next:CustomerPriceAmounts;
  previousAuthoritative?:CustomerPriceAmounts|null;
  preliminaryPackage?:PreliminaryPackageAmounts|null;
  preliminaryDirect?:Partial<CustomerPriceAmounts>|null;
}):string {
  const {next,previousAuthoritative,preliminaryPackage,preliminaryDirect}=input;
  if(previousAuthoritative){
    const fields=(['subtotalCents','discountCents','deliveryFeeCents','taxCents','totalCents','depositCents','remainingBalanceCents','setupFeeCents'] as const);
    if(fields.some(field=>(previousAuthoritative[field]??0)!==(next[field]??0)))
      return "Your final price has changed. Review the updated amounts below before authorizing your booking.";
  }else if(preliminaryPackage){
    // The cart preview intentionally has no authoritative delivery, tax or deposit.
    // Compare only the rental, discount and setup values it actually knew.
    if(preliminaryPackage.rentalSubtotalCents+preliminaryPackage.addonSubtotalCents+preliminaryPackage.setupFeeCents!==next.subtotalCents||
      preliminaryPackage.discountCents!==next.discountCents||
      preliminaryPackage.setupFeeCents!==(next.setupFeeCents??0))
      return "Your final price has changed. Review the updated amounts below before authorizing your booking.";
  }else if(preliminaryDirect){
    const known=(['subtotalCents','discountCents','deliveryFeeCents','taxCents','totalCents','depositCents','remainingBalanceCents','setupFeeCents'] as const);
    if(known.some(field=>typeof preliminaryDirect[field]==="number"&&Number.isSafeInteger(preliminaryDirect[field])&&preliminaryDirect[field]!==next[field]))
      return "Your final price has changed. Review the updated amounts below before authorizing your booking.";
  }
  return "Final pricing is ready. Review the total, deposit, remaining balance, tax and delivery before authorizing your booking.";
}
