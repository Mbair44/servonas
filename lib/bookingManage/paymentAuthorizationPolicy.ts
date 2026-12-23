export const AUTH_TERMS_VERSION="jira136_v1";
export const authorizationEnabled=(businessId:string,env:Record<string,string|undefined>=process.env)=>
 Boolean(businessId&&env.JIRA136_REAUTH_ENABLED==="true"&&env.JIRA136_REAUTH_BUSINESS_ID===businessId);

function matchingAuthorization(a:any,b:any,accepted=false){
 return Boolean(a&&b&&new Date(a.booking_revision).getTime()===new Date(b.updated_at).getTime()&&
  a.customer_id===b.customer_id&&a.total_cents===b.total_cents&&a.paid_cents===b.amount_paid_cents&&
  a.amount_cents===b.balance_due_cents&&a.amount_cents>0&&a.currency==="USD"&&
  a.terms_version===AUTH_TERMS_VERSION&&(accepted?["confirmed","paid","completed"]:["confirmed","paid"]).includes(b.status)&&
  b.payment_reconciliation_status!=="reconciliation_required"&&a.stripe_customer_id===b.stripe_customer_id);
}
export function authorizationCurrent(a:any,b:any,now=Date.now()){
 return Boolean(matchingAuthorization(a,b)&&a.status==="requested"&&new Date(a.expires_at).getTime()>now&&
  new Date(a.charge_at).getTime()>now);
}
export function authorizationAcceptedCurrent(a:any,b:any){
 return Boolean(matchingAuthorization(a,b,true)&&a.status==="authorized"&&a.stripe_payment_method_id&&
  a.stripe_payment_method_id===b.stripe_payment_method_id&&b.final_payment_authorized_at&&
  b.final_payment_authorization_version==="jira136_reauth_v1"&&
  new Date(a.charge_at).getTime()===new Date(b.balance_charge_scheduled_for).getTime());
}
