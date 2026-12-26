/** Legacy scheduled-card replacement requires an existing authorization.
 * Revision-based bookings must use the dedicated reauthorization flow. */
export function canReplaceScheduledCard(b:{status:string;final_payment_authorized_at?:string|null;final_payment_authorization_version?:string|null;balance_charge_scheduled_for?:string|null;balance_due_cents?:number|null;updated_at?:string|null}){
 return ["paid","confirmed","completed"].includes(b.status)&&Boolean(b.final_payment_authorized_at&&b.updated_at&&b.balance_charge_scheduled_for)
  &&!String(b.final_payment_authorization_version??"").startsWith("jira136")
  &&new Date(b.balance_charge_scheduled_for??"").getTime()>Date.now()&&Number(b.balance_due_cents)>0;
}
