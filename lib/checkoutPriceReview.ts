export function checkoutPriceReviewMessage(previousTotal:number,previousDeposit:number,previousRemaining:number,next:{totalCents?:unknown;depositCents?:unknown;remainingBalanceCents?:unknown}){
 const unchanged=Number(next.totalCents)===previousTotal&&Number(next.depositCents)===previousDeposit&&Number(next.remainingBalanceCents)===previousRemaining;
 return unchanged?"Review your final price below, then submit again to continue.":"Your final price has changed. Review the updated amounts below, then submit again to continue.";
}
