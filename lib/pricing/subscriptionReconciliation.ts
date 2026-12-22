import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {subscriptionPlanPriceCents, isPaidSubscriptionPlan} from "./subscriptionPlans";
import {stripeClient} from "../stripeConnect";

export class SubscriptionReconciliationError extends Error {}
class ConcurrentSubscriptionUpdate extends SubscriptionReconciliationError {}

// The platform key is deliberately used without a Stripe-Account header.
// Pin the platform account and mode so Connect objects cannot be substituted.
export async function verifyBillingPrice(stripe:Stripe,priceId:string,plan:"growth"|"scale"){
 const expectedAccount=process.env.STRIPE_SERVONAS_BILLING_ACCOUNT_ID;
 const mode=process.env.STRIPE_SERVONAS_BILLING_MODE;
 if(!expectedAccount||!["test","live"].includes(mode??""))throw new SubscriptionReconciliationError("Platform billing account is not configured.");
 const [account,price]=await Promise.all([stripe.accounts.retrieve(),stripe.prices.retrieve(priceId,{expand:["product"]})]);
 const product=price.product;
 if(account.id!==expectedAccount||price.livemode!==(mode==="live")||!price.active||
  typeof product==="string"||("deleted" in product&&product.deleted)||!("active" in product)||!product.active||
  product.livemode!==price.livemode||price.currency!=="usd"||price.unit_amount!==subscriptionPlanPriceCents(plan)||
  price.recurring?.interval!=="month"||price.recurring.interval_count!==1)
  throw new SubscriptionReconciliationError("Subscription price or platform account needs review.");
 return price;
}

type Receipt={id:string;token:string;createdAt:string};
type RecordRow={stripe_customer_id:string|null;stripe_subscription_id:string|null;stripe_checkout_session_id:string|null;stripe_price_id:string|null;plan_key:string|null;status:string;reconciliation_version:number};

// Read the version before retrieving Stripe state. The RPC rejects a stale snapshot.
export async function reconcileSubscription(db:SupabaseClient,businessId:string,subscriptionId:string,receipt?:Receipt,provider?:Stripe){
 // Each retry rereads both the database version and Stripe state.
 for(let attempt=0;;attempt++){
  try{return await reconcileSubscriptionOnce(db,businessId,subscriptionId,receipt,provider);}
  catch(error){
   if(!(error instanceof ConcurrentSubscriptionUpdate)||attempt>=3)throw error;
   await new Promise(resolve=>setTimeout(resolve,25*(attempt+1)));
  }
 }
}

async function reconcileSubscriptionOnce(db:SupabaseClient,businessId:string,subscriptionId:string,receipt?:Receipt,provider?:Stripe){
 const {data:row,error}=await db.from("business_platform_subscriptions")
  .select("stripe_customer_id,stripe_subscription_id,stripe_checkout_session_id,stripe_price_id,plan_key,status,reconciliation_version")
  .eq("business_id",businessId).maybeSingle();
 if(error||!row)throw new SubscriptionReconciliationError("Subscription association is unavailable.");
 const record=row as RecordRow;
 const stripe=provider??stripeClient();
 const sub=await stripe.subscriptions.retrieve(subscriptionId,{expand:["latest_invoice"]});
 const customer=typeof sub.customer==="string"?sub.customer:sub.customer.id;
 if(sub.metadata.business_id!==businessId||sub.metadata.platform!=="servonas"||
  customer!==record.stripe_customer_id||(record.stripe_subscription_id&&record.stripe_subscription_id!==sub.id))
  throw new SubscriptionReconciliationError("Subscription ownership could not be verified.");
 const items=sub.items.data;
 if(items.length!==1||items[0].quantity!==1)throw new SubscriptionReconciliationError("Subscription items need review.");
 const price=items[0].price.id;
 const {data:mapping,error:mapError}=await db.from("servonas_subscription_plan_prices")
  .select("plan_key").eq("stripe_price_id",price).eq("active",true).maybeSingle();
 if(mapError||!mapping||!isPaidSubscriptionPlan(mapping.plan_key))throw new SubscriptionReconciliationError("Subscription price is not mapped.");
 const verifiedPrice=await verifyBillingPrice(stripe,price,mapping.plan_key);
 if(sub.livemode!==verifiedPrice.livemode)throw new SubscriptionReconciliationError("Subscription mode mismatch.");
 let trialVerified=false;
 if(!record.stripe_subscription_id||sub.status==="trialing"){
  const sessionId=record.stripe_checkout_session_id;
  if(!sessionId)throw new SubscriptionReconciliationError("Checkout association is unavailable.");
  const [session,attemptResult]=await Promise.all([
   stripe.checkout.sessions.retrieve(sessionId),
   db.from("subscription_checkout_attempts").select("plan_key,payload,state,session_id")
    .eq("business_id",businessId).maybeSingle(),
  ]);
  const attempt=attemptResult.data;
  const sessionSub=typeof session.subscription==="string"?session.subscription:session.subscription?.id;
  const sessionCustomer=typeof session.customer==="string"?session.customer:session.customer?.id;
  if(attemptResult.error||!attempt||attempt.state!=="open"||attempt.session_id!==session.id||
   attempt.plan_key!==mapping.plan_key||attempt.payload?.priceId!==price||session.status!=="complete"||
   session.metadata?.purpose!=="servonas_subscription"||session.metadata.business_id!==businessId||
   sessionSub!==sub.id||sessionCustomer!==customer)
   throw new SubscriptionReconciliationError("Completed checkout could not be verified.");
  const days=Number(attempt.payload?.trialDays??0);
  trialVerified=Number.isInteger(days)&&days>0&&!!sub.trial_start&&!!sub.trial_end&&
   sub.trial_end>sub.trial_start&&sub.trial_end-sub.trial_start<=days*86400;
 }
 const invoice=sub.latest_invoice;
 const invoicePaidForPrice=!!invoice&&typeof invoice!=="string"&&invoice.status==="paid"&&invoice.amount_paid>0&&
  (typeof invoice.customer==="string"?invoice.customer:invoice.customer?.id)===customer&&
  invoice.lines.data.some(line=>line.price?.id===price&&line.amount>0);
 // A lower tier can use the previously paid current period. Never use this
 // proof for an upgrade or an initial subscription.
 const nowSeconds=Math.floor(Date.now()/1000);
 const downgradeCovered=!!record.stripe_subscription_id&&record.status==="active"&&record.plan_key==="scale"&&
  mapping.plan_key==="growth"&&sub.status==="active"&&!!record.stripe_price_id&&!!invoice&&typeof invoice!=="string"&&
  invoice.status==="paid"&&invoice.amount_paid>0&&
  (typeof invoice.customer==="string"?invoice.customer:invoice.customer?.id)===customer&&
  invoice.lines.data.some(line=>line.price?.id===record.stripe_price_id&&line.amount>0&&line.period.end>nowSeconds);
 let previouslyCollectedPeriod=false;
 if(!invoicePaidForPrice&&!downgradeCovered&&record.stripe_subscription_id&&record.status==="active"&&
    record.stripe_price_id===price&&sub.status==="active"&&invoice&&typeof invoice!=="string"&&
    invoice.id&&invoice.status==="paid"&&invoice.amount_paid>0&&
    (typeof invoice.customer==="string"?invoice.customer:invoice.customer?.id)===customer&&
    invoice.lines.data.some(line=>line.amount>0&&line.period.end>nowSeconds)){
  const {data:collection,error:collectionError}=await db.from("platform_subscription_collections")
   .select("amount_cents").eq("business_id",businessId).eq("stripe_invoice_id",invoice.id).maybeSingle();
  previouslyCollectedPeriod=!collectionError&&collection?.amount_cents===invoice.amount_paid;
 }
 const paidVerified=invoicePaidForPrice||downgradeCovered||previouslyCollectedPeriod;
 if(!record.stripe_subscription_id&&!(sub.status==="active"&&paidVerified||sub.status==="trialing"&&trialVerified))
  throw new SubscriptionReconciliationError("Initial payment or approved trial is not complete.");
 const periodEnd=(sub as Stripe.Subscription&{current_period_end?:number}).current_period_end??(items[0] as typeof items[0]&{current_period_end?:number}).current_period_end;
 const date=(v:number|null|undefined)=>v?new Date(v*1000).toISOString():null;
 const {data:result,error:syncError}=await db.rpc("reconcile_servonas_subscription",{
  p_business:businessId,p_expected_version:record.reconciliation_version,
  p_snapshot:{subscription:sub.id,customer,price,status:sub.status,session:record.stripe_checkout_session_id,
   paidVerified,trialVerified,paidInvoiceId:invoicePaidForPrice&&invoice&&typeof invoice!=="string"?invoice.id:null,
   paidAmountCents:invoicePaidForPrice&&invoice&&typeof invoice!=="string"?invoice.amount_paid:null,
   paidCurrency:invoicePaidForPrice&&invoice&&typeof invoice!=="string"?invoice.currency:null,
   paidAt:invoicePaidForPrice&&invoice&&typeof invoice!=="string"?date(invoice.status_transitions?.paid_at):null,
   trialEnd:date(sub.trial_end),periodEnd:date(periodEnd),
   cancelAtPeriodEnd:sub.cancel_at_period_end,eventCreatedAt:receipt?.createdAt??null},
  p_event_id:receipt?.id??null,p_token:receipt?.token??null,
 });
 if(syncError?.code==="40001")throw new ConcurrentSubscriptionUpdate("Subscription changed concurrently.");
 if(syncError)throw new SubscriptionReconciliationError("Subscription synchronization needs retry.");
 return result as string;
}
