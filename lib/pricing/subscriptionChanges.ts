import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import type {PaidSubscriptionPlan} from "./subscriptionPlans";

export async function changeSubscriptionPlan(
 db:SupabaseClient,stripe:Stripe,subscription:Stripe.Subscription,businessId:string,
 current:PaidSubscriptionPlan,target:PaidSubscriptionPlan,priceId:string
){
 if(subscription.status!=="active")throw new Error("Plan changes require an active paid subscription.");
 if(current===target)throw new Error("This plan is already active.");
 const item=subscription.items.data[0];
 if(!item||subscription.items.data.length!==1||item.quantity!==1)throw new Error("Subscription items need review.");
 const periodEnd=(subscription as Stripe.Subscription&{current_period_end?:number}).current_period_end??
  (item as typeof item&{current_period_end?:number}).current_period_end;
 if(!periodEnd)throw new Error("Billing period is unavailable.");
 if(subscription.schedule)throw new Error("A scheduled change already exists. Contact support to revise it.");
 if(current==="growth"&&target==="scale"){
  // Pending updates keep the old price until the prorated invoice is paid.
  // Stripe restricts parameters allowed with pending_if_incomplete.
  const updated=await stripe.subscriptions.update(subscription.id,{
   items:[{id:item.id,price:priceId}],proration_behavior:"always_invoice",
   payment_behavior:"pending_if_incomplete",
  },{idempotencyKey:`servonas-upgrade:${subscription.id}:${periodEnd}:${priceId}`});
  return {subscription:updated,scheduled:false,effectiveAt:null};
 }
 if(current!=="scale"||target!=="growth"||subscription.status!=="active"||
    subscription.cancel_at_period_end||subscription.pending_update||subscription.pause_collection||
    subscription.default_tax_rates?.length||subscription.discounts?.length||subscription.automatic_tax?.enabled)
  throw new Error("This subscription needs review before a downgrade can be scheduled.");
 const {data:existing,error:readError}=await db.from("platform_subscription_scheduled_changes")
  .select("schedule_id,target_plan,effective_at").eq("business_id",businessId).maybeSingle();
 if(readError)throw new Error("Scheduled change status is unavailable.");
 if(existing)throw new Error("A scheduled change already exists.");
 const schedule=await stripe.subscriptionSchedules.create({from_subscription:subscription.id},
  {idempotencyKey:`servonas-downgrade-create:${subscription.id}:${periodEnd}`});
 const phase=schedule.phases[0];
 if(!phase||phase.end_date!==periodEnd)throw new Error("Stripe schedule needs review.");
 const currentPrice=typeof item.price==="string"?item.price:item.price.id;
 await stripe.subscriptionSchedules.update(schedule.id,{
  end_behavior:"release",proration_behavior:"none",
  metadata:{platform:"servonas",business_id:businessId,purpose:"scheduled_downgrade"},
  phases:[
   {start_date:phase.start_date,end_date:periodEnd,items:[{price:currentPrice,quantity:1}],proration_behavior:"none"},
   {start_date:periodEnd,iterations:1,items:[{price:priceId,quantity:1}],proration_behavior:"none"},
  ],
 },{idempotencyKey:`servonas-downgrade-update:${schedule.id}:${priceId}`});
 const effectiveAt=new Date(periodEnd*1000).toISOString();
 const {error}=await db.from("platform_subscription_scheduled_changes").insert({
  business_id:businessId,subscription_id:subscription.id,schedule_id:schedule.id,target_plan:target,effective_at:effectiveAt,
 });
 if(error)throw new Error("Stripe schedule was created but needs reconciliation.");
 return {subscription,scheduled:true,effectiveAt};
}
