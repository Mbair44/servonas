import type {SupabaseClient} from "@supabase/supabase-js";
import type Stripe from "stripe";
import {feeCapProgress,chargeTransparency,directChargeFeePayer} from "./paymentTransparency";
import {platformFeeCollectionEnabled} from "./platformFeeEngine";

export async function loadFeeCycle(db:SupabaseClient,businessId:string){
 const {data:profile,error}=await db.from("business_pricing_profiles").select("billing_anchor_at,rollout_enabled,plan_key").eq("business_id",businessId).maybeSingle();
 if(error||!profile?.billing_anchor_at)return null;
 const {data:bounds,error:boundsError}=await db.rpc("pricing_billing_cycle_bounds",{p_anchor:profile.billing_anchor_at,p_at:new Date().toISOString()});
 const bound=Array.isArray(bounds)?bounds[0]:bounds;
 if(boundsError||!bound?.cycle_starts_at||!bound?.cycle_ends_at)return null;
 const {data:cycle,error:cycleError}=await db.from("platform_fee_cycles").select("captured_cents,reserved_cents,cap_cents")
  .eq("business_id",businessId).eq("cycle_starts_at",bound.cycle_starts_at).maybeSingle();
 if(cycleError)return null;
 return {start:bound.cycle_starts_at as string,end:bound.cycle_ends_at as string,
  ...feeCapProgress(Number(cycle?.captured_cents??0),Number(cycle?.reserved_cents??0),Number(cycle?.cap_cents??9900)),
  collecting:profile.rollout_enabled===true&&["starter","growth","scale"].includes(profile.plan_key)&&platformFeeCollectionEnabled()};
}
export type PaymentReference={id:string;provider:string;provider_account_id:string|null;provider_charge_id:string|null;payment_method_type:string|null;amount_cents:number;currency:string;status:string;created_at:string};
export async function loadTransactionEvidence(payment:PaymentReference,businessId:string,mappedAccountId:string|null,stripe:Pick<Stripe,"charges"|"accounts">){
 if(payment.provider==="offline")return {kind:"offline" as const};
 if(payment.provider!=="stripe"||!mappedAccountId||payment.provider_account_id!==mappedAccountId||!payment.provider_charge_id)return {kind:"unavailable" as const};
 try{
  const account=await stripe.accounts.retrieve(mappedAccountId);
  if("deleted" in account&&account.deleted)return {kind:"unavailable" as const};
  if(account.id!==mappedAccountId)return {kind:"unavailable" as const};
  if(account.metadata?.business_id&&account.metadata.business_id!==businessId)return {kind:"unavailable" as const};
  const charge=await stripe.charges.retrieve(payment.provider_charge_id,{expand:["balance_transaction","application_fee"]},{stripeAccount:mappedAccountId});
  if(charge.metadata?.business_id&&charge.metadata.business_id!==businessId)return {kind:"unavailable" as const};
  if(charge.id!==payment.provider_charge_id||charge.amount!==Number(payment.amount_cents)||charge.currency.toUpperCase()!==payment.currency.toUpperCase())return {kind:"unavailable" as const};
  return {kind:"stripe" as const,details:chargeTransparency(charge),feePayer:directChargeFeePayer(account)};
 }catch{return {kind:"unavailable" as const};}
}

export async function loadPlatformAdjustments(db:SupabaseClient,businessId:string,chargeId:string){
 const {data:reservation,error}=await db.from("platform_fee_reservations").select("id")
  .eq("business_id",businessId).eq("provider_charge_id",chargeId).maybeSingle();
 if(error)return null;
 if(!reservation)return [];
 const {data,error:ledgerError}=await db.from("platform_fee_ledger").select("event_type,amount_cents,occurred_at")
  .eq("business_id",businessId).eq("reservation_id",reservation.id)
  .in("event_type",["refund_reversal","dispute_fee_reversal","dispute_fee_recovery"]).order("occurred_at");
 return ledgerError?null:(data??[]) as {event_type:string;amount_cents:number;occurred_at:string}[];
}
