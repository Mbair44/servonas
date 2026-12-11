/**
 * Canonical effective obligation for a booking after committed amendments.
 * Historical invoice lines and accepted snapshots are inputs only; callers must
 * never rewrite them to make the current balance agree.
 */
export type EffectiveObligationInput={
 base:{subtotalCents:number;discountCents:number;taxCents:number;totalCents:number;amountPaidCents:number;refundedCents?:number};
 adjustments?:Array<{status:string;subtotalDeltaCents?:number;discountDeltaCents?:number;taxDeltaCents?:number;totalDeltaCents?:number;additionalAmountDueCents?:number;collectedOverpaymentCents?:number}>;
};
export type EffectiveObligation={subtotalCents:number;discountCents:number;taxCents:number;totalCents:number;amountPaidCents:number;refundedCents:number;balanceDueCents:number;collectableBalanceCents:number;refundableOverpaymentCents:number};
const cents=(value:number|undefined)=>Number.isFinite(value)?Math.trunc(value??0):0;
export function effectiveBookingObligation(input:EffectiveObligationInput):EffectiveObligation{
 const base=input.base;
 const committed=(input.adjustments??[]).filter(a=>a.status==="committed");
 const subtotalCents=cents(base.subtotalCents)+committed.reduce((n,a)=>n+cents(a.subtotalDeltaCents),0);
 const discountCents=cents(base.discountCents)+committed.reduce((n,a)=>n+cents(a.discountDeltaCents),0);
 const taxCents=cents(base.taxCents)+committed.reduce((n,a)=>n+cents(a.taxDeltaCents),0);
 const totalCents=Math.max(0,cents(base.totalCents)+committed.reduce((n,a)=>n+cents(a.totalDeltaCents),0));
 const amountPaidCents=Math.max(0,cents(base.amountPaidCents));
 const refundedCents=Math.max(0,cents(base.refundedCents));
 const balanceDueCents=Math.max(0,totalCents-amountPaidCents+refundedCents);
 const refundableOverpaymentCents=Math.max(0,amountPaidCents-refundedCents-totalCents);
 return {subtotalCents,discountCents,taxCents,totalCents,amountPaidCents,refundedCents,balanceDueCents,collectableBalanceCents:balanceDueCents,refundableOverpaymentCents};
}
