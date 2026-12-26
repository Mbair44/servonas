/** The booking row contains committed amendment totals. Never add adjustment
 * snapshots to those totals a second time. Inconsistent rows require review. */
export function recoveryBalance(b: {total_cents:unknown;amount_paid_cents:unknown;refunded_cents?:unknown;balance_due_cents:unknown}):number|null {
 const values=[b.total_cents,b.amount_paid_cents,b.refunded_cents??0,b.balance_due_cents];
 if(values.some(v=>v==null||!Number.isSafeInteger(Number(v))||Number(v)<0))return null;
 const [total,paid,refunded,stored]=values.map(Number);
 if(refunded>paid)return null;
 const calculated=Math.max(0,total-paid+refunded);
 return stored===calculated?calculated:null;
}
