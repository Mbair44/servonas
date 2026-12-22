import type {SupabaseClient} from "@supabase/supabase-js";
import type Stripe from "stripe";
import type {PaidSubscriptionPlan} from "./subscriptionPlans";
import {verifyBillingPrice} from "./subscriptionReconciliation";

export class SubscriptionCheckoutError extends Error{}
function completedCheckoutReturn(base:string,session:Stripe.Checkout.Session){
 if(session.status!=="complete"||!session.subscription)throw new SubscriptionCheckoutError("Checkout status needs review.");
 return `${base}/api/stripe/subscription-return?session_id=${encodeURIComponent(session.id)}`;
}
export type CheckoutPayload={priceId:string;trialDays:number;source:"onboarding"|"settings";slug:string;email:string|null;name:string};
type Attempt={attempt_id:string;plan_key:PaidSubscriptionPlan;payload:CheckoutPayload;session_id:string|null;state:string};
export async function openSubscriptionCheckout(db:SupabaseClient,stripe:Stripe,business:{id:string;name:string;display_name?:string|null;email?:string|null},plan:PaidSubscriptionPlan,payload:CheckoutPayload,base:string){
 await verifyBillingPrice(stripe,payload.priceId,plan);
 const {data:mapping,error:mapError}=await db.from("servonas_subscription_plan_prices").select("plan_key").eq("stripe_price_id",payload.priceId).eq("active",true).maybeSingle();
 if(mapError||mapping?.plan_key!==plan)throw new SubscriptionCheckoutError("Subscription pricing is not ready. Please contact support.");
 const {data:existing,error:existingError}=await db.from("business_platform_subscriptions")
  .select("stripe_customer_id,stripe_subscription_id,stripe_checkout_session_id,status").eq("business_id",business.id).maybeSingle();
 const ended=!!existing?.stripe_subscription_id&&["canceled","incomplete_expired"].includes(existing.status);
 if(existingError||(existing?.stripe_subscription_id&&!ended))throw new SubscriptionCheckoutError("Manage your existing subscription in billing settings.");
 if(existing?.stripe_customer_id){
  const customer=await stripe.customers.retrieve(existing.stripe_customer_id);
  if(("deleted" in customer&&customer.deleted)||!("metadata" in customer)||customer.metadata.business_id!==business.id||customer.metadata.platform!=="servonas")
   throw new SubscriptionCheckoutError("Billing customer ownership needs review.");
 }
 if(existing?.stripe_checkout_session_id&&!ended){
  const prior=await stripe.checkout.sessions.retrieve(existing.stripe_checkout_session_id);
  if(prior.metadata?.business_id!==business.id||prior.metadata?.purpose!=="servonas_subscription")throw new SubscriptionCheckoutError("Previous checkout ownership needs review.");
  if(prior.status==="open"&&prior.url){
   if(prior.metadata?.plan_key!==plan)throw new SubscriptionCheckoutError("Another plan checkout is in progress. Finish or allow it to expire first.");
   const items=await stripe.checkout.sessions.listLineItems(prior.id,{limit:2});
   if(items.data.length!==1||items.data[0].price?.id!==payload.priceId)throw new SubscriptionCheckoutError("Previous checkout pricing needs review.");
   return prior.url;
  }
  if(prior.status==="complete")return completedCheckoutReturn(base,prior);
  if(prior.status!=="expired")throw new SubscriptionCheckoutError("Previous checkout status needs review.");
 }
 // A customer with any previous platform subscription is not offered a second trial.
 // Provider lookup failure aborts checkout rather than granting a trial.
 if(existing?.stripe_customer_id){
  const history=await stripe.subscriptions.list({customer:existing.stripe_customer_id,status:"all",limit:1});
  if(history.data.length)payload={...payload,trialDays:0};
 }
 if(payload.trialDays>0){
  const {data:eligible,error:trialError}=await db.rpc("p0_reserve_subscription_trial",{p_business:business.id});
  if(trialError)throw new SubscriptionCheckoutError("Trial eligibility could not be verified.");
  payload={...payload,trialDays:eligible===true?30:0};
 }
 const {data,error}=await db.rpc("reserve_subscription_checkout",{p_business:business.id,p_plan:plan,p_payload:payload});
 if(error||!data)throw new SubscriptionCheckoutError("Checkout could not be reserved. Check billing settings or contact support.");
 const attempt=data as Attempt;
 if(attempt.plan_key!==plan)throw new SubscriptionCheckoutError("Another plan checkout is in progress. Finish or allow it to expire first.");
 if(attempt.payload.priceId!==payload.priceId)throw new SubscriptionCheckoutError("The pending checkout price needs review.");
 if(attempt.session_id){
  const session=await stripe.checkout.sessions.retrieve(attempt.session_id);
  if(session.metadata?.business_id!==business.id||session.metadata?.purpose!=="servonas_subscription")throw new SubscriptionCheckoutError("Checkout ownership needs review.");
  if(session.status==="open"&&session.url)return session.url;
  if(session.status==="complete")return completedCheckoutReturn(base,session);
  if(session.status==="expired"){
   await db.rpc("expire_subscription_checkout",{p_business:business.id,p_attempt:attempt.attempt_id,p_session:session.id});
   throw new SubscriptionCheckoutError("The previous checkout expired. Please start checkout again.");
  }
  throw new SubscriptionCheckoutError("Checkout status is unavailable.");
 }
 let customer=existing?.stripe_customer_id as string|null|undefined;
 if(!customer){
  const created=await stripe.customers.create({email:attempt.payload.email||undefined,name:attempt.payload.name,metadata:{business_id:business.id,platform:"servonas"}},{idempotencyKey:`servonas-customer:${attempt.attempt_id}`});
  customer=created.id;
 }
 const p=attempt.payload;
 const session=await stripe.checkout.sessions.create({
  mode:"subscription",customer,line_items:[{price:p.priceId,quantity:1}],payment_method_collection:"always",
  subscription_data:{...(p.trialDays>0?{trial_period_days:p.trialDays}:{}),metadata:{business_id:business.id,platform:"servonas",plan_key:plan}},
  metadata:{business_id:business.id,business_slug:p.slug,purpose:"servonas_subscription",return_source:p.source,plan_key:plan},
  success_url:`${base}/api/stripe/subscription-return?session_id={CHECKOUT_SESSION_ID}`,
  cancel_url:p.source==="settings"?`${base}/app/${encodeURIComponent(p.slug)}/setup/subscription?plan=${plan}&canceled=1`:
   `${base}/onboarding?business=${encodeURIComponent(p.slug)}&billing=1`,
 },{idempotencyKey:`servonas-checkout:${attempt.attempt_id}`});
 const attached=await db.rpc("attach_subscription_checkout",{p_business:business.id,p_attempt:attempt.attempt_id,p_session:session.id,p_customer:customer});
 if(attached.error||!session.url)throw new SubscriptionCheckoutError("Checkout needs reconciliation. Retry or contact support.");
 return session.url;
}
