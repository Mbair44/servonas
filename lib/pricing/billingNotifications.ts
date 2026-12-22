import type {SupabaseClient} from "@supabase/supabase-js";

const copy:Record<string,[string,string]>={
 trial_started:["Your Servonas trial has started","Your paid-plan trial has started. Standard platform transaction fees apply."],
 trial_ending:["Your Servonas trial is ending","Your monthly subscription charge is approaching."],
 new_subscription:["New paid subscription","A business has made its first subscription payment."],
 payment_succeeded:["Subscription payment received","Your subscription payment was received."],
 payment_failed:["Subscription payment failed","Update your payment method in Servonas billing settings. A seven-day grace period applies to failed renewals."],
 payment_reminder:["Subscription payment reminder","Please update your payment method to restore billing."],
 grace_ended:["Subscription grace period ended","Paid access has ended unless another valid entitlement applies."],
 plan_changed:["Subscription plan updated","Your subscription plan has changed."],
 downgrade_scheduled:["Subscription downgrade scheduled","Your lower plan takes effect at the next billing cycle."],
 cancel_requested:["Subscription cancellation scheduled","Your subscription will end at the end of the paid period."],
 subscription_ended:["Subscription ended","Your workspace returns to Starter unless another valid entitlement applies."],
 complimentary_ending:["Complimentary access is ending","Your temporary access is approaching its expiration date."],
};
export function billingNotificationDestination(recipient:string|null,env:Record<string,string|undefined>=process.env){
 if(env.SERVONAS_BILLING_NOTIFICATIONS_ENABLED!=="true")return null;
 if(env.SERVONAS_BILLING_NOTIFICATION_MODE==="test"){
  const test=env.SERVONAS_BILLING_NOTIFICATION_TEST_RECIPIENT?.trim();
  return test&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(test)?test:null;
 }
 if(env.SERVONAS_BILLING_NOTIFICATION_MODE==="live")return recipient?.trim()||null;
 return null;
}

// Disabled by default. Test mode redirects every message to the approved test inbox.
export async function processBillingNotifications(db:SupabaseClient,env:Record<string,string|undefined>=process.env,send:typeof fetch=fetch){
 const since=env.SERVONAS_BILLING_NOTIFICATIONS_SINCE;
 if(env.SERVONAS_BILLING_NOTIFICATIONS_ENABLED!=="true"||!since||!Number.isFinite(Date.parse(since))||
  !env.RESEND_API_KEY||!env.EMAIL_FROM||!billingNotificationDestination(env.SERVONAS_BILLING_ADMIN_EMAIL??null,env))
  return {sent:0,failed:0,disabled:true};
 const queued=await db.rpc("p0_enqueue_billing_reminders");
 if(queued.error)throw new Error("Billing reminder scan failed.");
 const {data,error}=await db.rpc("p0_claim_billing_notices",{p_since:since,p_limit:25});
 if(error)throw new Error("Billing notification claim failed.");
 let sent=0,failed=0;
 for(const row of data??[]){
  const content=copy[row.kind],to=billingNotificationDestination(row.audience==="admin"?env.SERVONAS_BILLING_ADMIN_EMAIL??null:row.recipient,env);
  let ok=false;
  if(content&&to)try{
   const date=row.effective_at?` Effective date: ${new Date(row.effective_at).toISOString().slice(0,10)}.`:"";
   const response=await send("https://api.resend.com/emails",{method:"POST",headers:{
    Authorization:`Bearer ${env.RESEND_API_KEY}`,"Content-Type":"application/json","Idempotency-Key":`servonas-billing-${row.id}`},
    body:JSON.stringify({from:env.EMAIL_FROM,to:[to],subject:`${row.audience==="admin"?"Platform alert: ":""}${content[0]}`,text:content[1]+date+" Review billing in Servonas."})});
   ok=response.ok;
  }catch{/* Retry the same outbox entry and provider idempotency key. */}
  const finish=await db.rpc("p0_finish_billing_notice",{p_id:row.id,p_token:row.token,p_sent:ok});
  if(finish.error)throw new Error("Billing notification completion failed.");
  if(ok)sent++;else failed++;
 }
 return {sent,failed,disabled:false};
}
