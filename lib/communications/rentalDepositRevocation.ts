import type {SupabaseClient} from "@supabase/supabase-js";
import type Stripe from "stripe";

// Only Stripe can establish whether an already-issued link is still payable.
export async function revokeRentalDepositSessions(db:SupabaseClient,stripe:Stripe,scope?:{businessId:string;bookingId:string}){
 let query=db.from("rental_deposit_session_revocations").select("business_id,booking_id,session_id,account_id").is("resolved_at",null).limit(100);
 if(scope)query=query.eq("business_id",scope.businessId).eq("booking_id",scope.bookingId);
 const {data,error}=await query;
 if(error)throw error;
 let resolved=0;
 for(const row of data??[]){
  try{
   const {data:account,error:accountError}=await db.from("business_payment_accounts").select("provider_account_id").eq("business_id",row.business_id).eq("provider","stripe").maybeSingle();
   if(accountError||!account?.provider_account_id||(row.account_id&&row.account_id!==account.provider_account_id))continue;
   const accountId=account.provider_account_id;
   const retrieve=()=>stripe.checkout.sessions.retrieve(row.session_id,{expand:["payment_intent"]},{stripeAccount:accountId});
   let session=await retrieve();
   if(session.metadata?.booking_id!==row.booking_id||session.metadata?.business_id!==row.business_id||session.metadata?.payment_kind!=="rental_deposit_request")continue;
   const intent=()=>typeof session.payment_intent==="object"?session.payment_intent:null;
   if(session.status==="open"&&session.payment_status==="unpaid"&&(!session.payment_intent||["requires_payment_method","canceled"].includes(intent()?.status??""))){
    await stripe.checkout.sessions.expire(session.id,{}, {stripeAccount:accountId,idempotencyKey:`rental-reconciliation:expire:${session.id}`});
    session=await retrieve();
   }
   const outcome=session.payment_status==="paid"||intent()?.status==="succeeded"?"payment_observed":
    session.status==="expired"&&session.payment_status==="unpaid"&&(!session.payment_intent||["requires_payment_method","canceled"].includes(intent()?.status??""))?"expired":null;
   if(!outcome)continue;
   // Never release fees or alter payment records here. Webhooks reconcile accepted payments.
   const update=await db.from("rental_deposit_session_revocations").update({resolved_at:new Date().toISOString(),outcome}).eq("business_id",row.business_id).eq("booking_id",row.booking_id).eq("session_id",row.session_id).is("resolved_at",null);
   if(!update.error)resolved++;
  }catch{/* Leave durable work pending for the next pass. */}
 }
 return resolved;
}
