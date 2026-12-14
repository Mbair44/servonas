/** Preview only. The PostgreSQL commit rechecks the collected payment ledger and pending refund claims under lock. */
export function amendmentFinancialConsequences(input:{originalTotalCents:number;newTotalCents:number;amountPaidCents:number;refundedCents:number}){
 const {originalTotalCents,newTotalCents,amountPaidCents,refundedCents}=input;
 for(const value of Object.values(input))if(!Number.isSafeInteger(value)||value<0)throw new Error("Amendment financial amounts must be nonnegative integer cents.");
 const netCollectedCents=Math.max(0,amountPaidCents-refundedCents);
 const originalUnpaidCents=Math.max(0,originalTotalCents-netCollectedCents);
 const reductionCents=Math.max(0,originalTotalCents-newTotalCents);
 const unpaidReductionCents=Math.min(originalUnpaidCents,reductionCents);
 const revisedUnpaidCents=Math.max(0,newTotalCents-netCollectedCents);
 const eligibleRefundCents=Math.min(Math.max(0,reductionCents-unpaidReductionCents),Math.max(0,netCollectedCents-newTotalCents));
 return {netCollectedCents,originalUnpaidCents,unpaidReductionCents,revisedUnpaidCents,eligibleRefundCents};
}
