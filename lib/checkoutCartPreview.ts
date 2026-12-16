export type CheckoutCartPreviewLine={
 id:string;
 name:string;
 quantity:number;
 amountCents:number|null;
};

export type CheckoutCartPreview={
 key:string;
 lines:CheckoutCartPreviewLine[];
 knownSubtotalCents:number|null;
 complete:boolean;
 discountCents:number;
 promoLabel:string|null;
};

/** Summarize existing cart prices without treating missing prices as zero. */
export function checkoutCartPreview(key:string,lines:CheckoutCartPreviewLine[],discountCents=0,promoLabel:string|null=null):CheckoutCartPreview{
 const known=lines.filter(line=>Number.isSafeInteger(line.amountCents)&&Number(line.amountCents)>=0);
 return {key,lines,knownSubtotalCents:known.length?known.reduce((sum,line)=>sum+Number(line.amountCents),0):null,
  complete:known.length===lines.length,discountCents:Number.isSafeInteger(discountCents)&&discountCents>0?discountCents:0,promoLabel};
}
