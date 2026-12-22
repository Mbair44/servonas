import type Stripe from "stripe";
import {NextResponse} from "next/server";
import {canManageBusiness} from "@/lib/access";
import {changeSubscriptionPlan} from "@/lib/pricing/subscriptionChanges";
import {reconcileSubscription,verifyBillingPrice} from "@/lib/pricing/subscriptionReconciliation";
import {buildBillingSummary} from "@/lib/pricing/billingSummary";
import {configuredSubscriptionPriceId,isPaidSubscriptionPlan,type PaidSubscriptionPlan} from "@/lib/pricing/subscriptionPlans";
import {stripeClient} from "@/lib/stripeConnect";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
function supabaseAdmin(){const db=getSupabaseAdmin();if(!db)throw new Error("Billing service unavailable.");return db;}
import {requireWorkspace} from "@/lib/workspace";

export const runtime="nodejs";

async function context(slug:string){
 const workspace=await requireWorkspace(slug,{suppressPlatformAdminAudit:true});
 if(!canManageBusiness(workspace.role))return {error:NextResponse.json({error:"Only owners and administrators can manage billing."},{status:403})};
 return {workspace};
}

export async function GET(_:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,access=await context(businessSlug);if("error" in access)return access.error;
 const {supabase,business}=access.workspace;
 const [{data:profile,error:profileError},{data:subscription},{data:cycle},{data:usage,error:usageError},{count:activeNumbers},{data:scheduled}]=await Promise.all([
  supabase.from("business_pricing_profiles").select("plan_key,rollout_enabled,billing_anchor_at").eq("business_id",business.id).maybeSingle(),
  supabase.from("business_platform_subscriptions").select("status,plan_key,current_period_ends_at,trial_ends_at,cancel_at_period_end").eq("business_id",business.id).maybeSingle(),
  supabase.from("platform_fee_cycles").select("id,cycle_starts_at,cycle_ends_at,captured_cents,reserved_cents").eq("business_id",business.id).order("cycle_starts_at",{ascending:false}).limit(1).maybeSingle(),
  supabase.from("manual_booking_usage_ledger").select("id,cycle_starts_at").eq("business_id",business.id).in("state",["reserved","consumed"]),
  supabase.from("twilio_phone_numbers").select("id",{count:"exact",head:true}).eq("business_id",business.id).eq("status","active").eq("provisioning_status","active"),
  supabase.from("platform_subscription_scheduled_changes").select("target_plan,effective_at").eq("business_id",business.id).maybeSingle(),
 ]);
 if(profileError||usageError)return NextResponse.json({error:"Billing details could not be loaded."},{status:503});
 const entitlement=access.workspace.entitlementSummary;
 const starter=entitlement.effectiveStatus==="active"&&entitlement.entitlement?.entitlement_key==="starter"
  &&entitlement.entitlement.source==="system"&&["self_service","lifecycle_fallback"].includes(String(entitlement.entitlement.metadata?.provisioned_by));
 let displayCycle=cycle;
 let used=usage?.length??0;
 if(starter||(profile?.rollout_enabled&&profile.billing_anchor_at)){
  const {data:bounds,error:boundsError}=await supabase.rpc("pricing_billing_cycle_bounds",{
   p_anchor:profile?.rollout_enabled&&profile.billing_anchor_at?profile.billing_anchor_at:entitlement.entitlement!.starts_at,p_at:new Date().toISOString()
  });
  if(boundsError||!bounds?.[0]||!usage)return NextResponse.json({error:"Booking usage could not be loaded."},{status:503});
  const current=bounds[0];
  displayCycle=cycle&&new Date(cycle.cycle_starts_at).getTime()===new Date(current.cycle_starts_at).getTime()?cycle:{...current,captured_cents:0,reserved_cents:0};
  used=usage.filter(row=>new Date(row.cycle_starts_at).getTime()===new Date(current.cycle_starts_at).getTime()).length;
 }
 const eligible=displayCycle?.id?await supabase.from("platform_fee_ledger").select("eligible_amount_cents").eq("business_id",business.id).eq("cycle_id",displayCycle.id).eq("event_type","captured"):{data:[]};
 const eligiblePaymentVolumeCents=(eligible.data??[]).reduce((sum:any,row:any)=>sum+Number(row.eligible_amount_cents??0),0);
 return NextResponse.json({...buildBillingSummary({planKey:profile?.plan_key,rolloutEnabled:profile?.rollout_enabled,selfServiceStarter:starter,subscription,cycle:displayCycle,eligiblePaymentVolumeCents,manualBookingUsed:used,activeCommunicationResources:activeNumbers??0}),...(starter?{manualBookingUsed:used,manualBookingLimit:10}:{}),
  ...(profile?.rollout_enabled?{remainingPlatformFeeCapCents:Math.max(0,9900-Number(displayCycle?.captured_cents??0)-Number(displayCycle?.reserved_cents??0))}:{}),
  pendingPlatformFeeCents:Number(displayCycle?.reserved_cents??0),pendingDowngrade:scheduled??null,subscriptionPlan:subscription?.plan_key??null,effectivePlan:entitlement.entitlement?.entitlement_key??null,lifecycleFallback:entitlement.lifecycleFallback??false,
  renewalAt:subscription?.current_period_ends_at??null,trialEndsAt:subscription?.trial_ends_at??null,
  graceEndsAt:entitlement.entitlement?.grace_period_ends_at??null,complimentary:entitlement.complimentary??false,complimentaryEndsAt:entitlement.complimentaryEndsAt??null},{headers:{"Cache-Control":"no-store"}});
}

export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,access=await context(businessSlug);if("error" in access)return access.error;
 const {supabase,business}=access.workspace;
 let body:{action?:string;plan?:string};try{body=await request.json();}catch{return NextResponse.json({error:"Invalid billing request."},{status:400});}
 const {data:record}=await supabase.from("business_platform_subscriptions").select("stripe_subscription_id,stripe_customer_id,plan_key").eq("business_id",business.id).maybeSingle();
 if(!record?.stripe_subscription_id)return NextResponse.json({error:"No completed subscription is available to manage."},{status:409});
 try{
  const stripe=stripeClient();let subscription:Stripe.Subscription=await stripe.subscriptions.retrieve(record.stripe_subscription_id);
  if(subscription.metadata.business_id!==business.id||subscription.metadata.platform!=="servonas"||(typeof subscription.customer==="string"?subscription.customer:subscription.customer.id)!==record.stripe_customer_id)return NextResponse.json({error:"Stripe subscription ownership could not be verified."},{status:409});
  if(body.action==="change_plan"&&!["active","trialing"].includes(subscription.status))return NextResponse.json({error:"Resolve the current payment status before changing plans."},{status:409});
  if(body.action==="reactivate"&&(!subscription.cancel_at_period_end||subscription.status==="canceled"))return NextResponse.json({error:"This cancellation cannot be reversed."},{status:409});
  if(body.action==="cancel"&&!["active","trialing","past_due"].includes(subscription.status))return NextResponse.json({error:"This subscription cannot be canceled here."},{status:409});
  if(body.action==="change_plan"){
   if(!isPaidSubscriptionPlan(body.plan??""))return NextResponse.json({error:"Choose Growth or Scale."},{status:400});
   const priceId=configuredSubscriptionPriceId(body.plan as PaidSubscriptionPlan);if(!priceId)return NextResponse.json({error:"Subscription plan is not configured."},{status:503});
   await verifyBillingPrice(stripe,priceId,body.plan as PaidSubscriptionPlan);
   const item=subscription.items.data[0];if(!item)return NextResponse.json({error:"Stripe subscription has no billable item."},{status:409});
   if(record.plan_key!=="growth"&&record.plan_key!=="scale")return NextResponse.json({error:"Current plan needs review."},{status:409});
   const change=await changeSubscriptionPlan(supabaseAdmin(),stripe,subscription,business.id,record.plan_key,body.plan as PaidSubscriptionPlan,priceId);
   if(change.scheduled)return NextResponse.json({ok:true,scheduled:true,effectiveAt:change.effectiveAt},{status:202});
   subscription=change.subscription;
  }else if(body.action==="cancel")subscription=await stripe.subscriptions.update(subscription.id,{cancel_at_period_end:true});
  else if(body.action==="reactivate")subscription=await stripe.subscriptions.update(subscription.id,{cancel_at_period_end:false});
  else if(body.action!=="sync")return NextResponse.json({error:"Unknown billing action."},{status:400});
  const admin=getSupabaseAdmin();
  if(!admin)throw new Error("Subscription synchronization is unavailable.");
  try{await reconcileSubscription(admin,business.id,subscription.id);}
  catch(error){
   if(["change_plan","cancel","reactivate"].includes(body.action??""))return NextResponse.json({ok:true,pending:true,status:subscription.status},{status:202});
   throw error;
  }
  return NextResponse.json({ok:true,status:subscription.status,cancelAtPeriodEnd:subscription.cancel_at_period_end});
 }catch(error){console.error("Tenant billing subscription management failed",{businessId:business.id,action:body.action,message:error instanceof Error?error.message:"Unknown error"});return NextResponse.json({error:"Stripe could not update this subscription."},{status:502});}
}
