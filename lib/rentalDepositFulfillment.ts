// The payment ledger trigger can update amount_paid_cents before booking
// confirmation. A replay must use the verified payment identity, never add it twice.
export function verifiedRentalDeposit(input:{
  booking:{status:string;total:number;deposit:number;paid:number;sessionId:string|null;agreementAccepted:boolean;reconciliationClear:boolean};
  session:{id:string;total:number;amount:number;currency:string|null;accountMatches:boolean};
  attempt:{amount:number;accountMatches:boolean}|null;
  ledgerMatches:boolean;
}):number {
  const {booking:b,session:s,attempt,ledgerMatches}=input;
  if(!b.agreementAccepted||!b.reconciliationClear||!s.accountMatches||!attempt?.accountMatches||attempt.amount!==s.amount||
    s.currency?.toLowerCase()!=="usd"||b.sessionId!==s.id||b.total!==s.total||
    !Number.isSafeInteger(s.amount)||s.amount<=0||b.deposit<=0||b.deposit>b.total||
    b.paid<0||b.paid>b.total||!["pending_payment","confirmed","paid","completed"].includes(b.status))
    throw new Error("The deposit payment requires reconciliation.");
  if(b.status!=="pending_payment"&&!ledgerMatches)throw new Error("The deposit payment requires reconciliation.");
  if(ledgerMatches&&b.paid>=b.deposit)return b.paid;
  if(b.status!=="pending_payment"||b.deposit-b.paid!==s.amount)throw new Error("The deposit payment requires reconciliation.");
  return Math.min(b.total,b.paid+s.amount);
}

export function rentalJobPaymentStatus(total:number,paid:number,balance:number){
  if(!Number.isSafeInteger(total)||!Number.isSafeInteger(paid)||!Number.isSafeInteger(balance)||total<0||paid<0||balance<0||paid+balance!==total)return null;
  return paid===0?"unpaid":balance===0?"paid":"partially_paid";
}
