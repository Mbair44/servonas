/** A pending booking stores the balance after the proposed deposit. */
export function collectibleDeposit(b:{status:unknown;total_cents:unknown;deposit_cents:unknown;amount_paid_cents:unknown;refunded_cents?:unknown;balance_due_cents:unknown}):number|null{
 if(b.status!=="pending_payment")return null;
 const values=[b.total_cents,b.deposit_cents,b.amount_paid_cents,b.refunded_cents??0,b.balance_due_cents];
 if(values.some(v=>v==null||!Number.isSafeInteger(Number(v))||Number(v)<0))return null;
 const [total,deposit,paid,refunded,remaining]=values.map(Number);
 if(refunded>0||deposit<=0||deposit>total||paid>=deposit||remaining!==total-deposit)return null;
 return deposit-paid;
}
