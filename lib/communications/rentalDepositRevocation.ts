import type {SupabaseClient} from "@supabase/supabase-js";
import type Stripe from "stripe";

type Revocation={business_id:string;booking_id:string;session_id:string;account_id:string|null;lease_token:string;attempt_count:number};
class RevocationFailure extends Error { readonly reason:string; constructor(reason:string){super(reason);this.reason=reason;} }
const failure=(reason:string):never=>{throw new RevocationFailure(reason);};
const retryAt=(attempt:number)=>new Date(Date.now()+Math.min(6*60*60_000,60_000*2**Math.min(Math.max(attempt-1,0),9))).toISOString();
function logFailure(row:Revocation,reason:string){
 // Never log Stripe response bodies, tokens, URLs or customer information.
 console.error("Rental deposit revocation failed",{businessId:row.business_id,bookingId:row.booking_id,sessionId:row.session_id,attempt:row.attempt_count,reason});
}

// Only Stripe can establish whether an already-issued link is still payable.
export async function revokeRentalDepositSessions(db:SupabaseClient,stripe:Stripe,scope?:{businessId:string;bookingId:string}){
 const {data,error}=await db.rpc("claim_rental_deposit_revocations",{
  p_business:scope?.businessId??null,p_booking:scope?.bookingId??null,p_limit:20
 });
 if(error)throw new Error("revocation_claim_failed");
 const rows=(data??[]) as Revocation[];
 let resolved=0;
 const processRow=async(row:Revocation)=>{
  const update=(values:Record<string,unknown>)=>db.from("rental_deposit_session_revocations").update(values)
   .eq("business_id",row.business_id).eq("booking_id",row.booking_id).eq("session_id",row.session_id)
   .eq("lease_token",row.lease_token).is("resolved_at",null).select("session_id").maybeSingle();
  try{
   const {data:account,error:accountError}=await db.from("business_payment_accounts").select("provider_account_id")
    .eq("business_id",row.business_id).eq("provider","stripe").maybeSingle();
   if(accountError||!account?.provider_account_id)throw new RevocationFailure("account_unavailable");
   if(row.account_id&&row.account_id!==account.provider_account_id)failure("account_mismatch");
   const accountId=account.provider_account_id as string;
   const retrieve=()=>stripe.checkout.sessions.retrieve(row.session_id,{expand:["payment_intent"]},{stripeAccount:accountId,timeout:10_000,maxNetworkRetries:0});
   let session=await retrieve();
   if(session.metadata?.booking_id!==row.booking_id||session.metadata?.business_id!==row.business_id||session.metadata?.payment_kind!=="rental_deposit_request")failure("session_identity_mismatch");
   const intent=()=>typeof session.payment_intent==="object"?session.payment_intent:null;
   if(session.status==="open"&&session.payment_status==="unpaid"&&(!session.payment_intent||["requires_payment_method","canceled"].includes(intent()?.status??""))){
    // Re-read on every retry, including after an ambiguous expiration response.
    await stripe.checkout.sessions.expire(session.id,{}, {stripeAccount:accountId,timeout:10_000,maxNetworkRetries:0,idempotencyKey:`rental-reconciliation:expire:${session.id}:${row.lease_token}`});
    session=await retrieve();
   }
   const outcome=session.payment_status==="paid"||intent()?.status==="succeeded"?"payment_observed":
    session.status==="expired"&&session.payment_status==="unpaid"&&(!session.payment_intent||["requires_payment_method","canceled"].includes(intent()?.status??""))?"expired":null;
   if(!outcome)failure("payment_state_uncertain");
   const saved=await update({resolved_at:new Date().toISOString(),outcome,lease_token:null,lease_until:null,last_error:null});
   if(saved.error)failure("resolution_write_failed");
   if(saved.data)resolved++;
  }catch(error){
   const reason=error instanceof RevocationFailure?error.reason:"stripe_or_database_error";
   logFailure(row,reason);
   try{
    const saved=await update({next_attempt_at:retryAt(row.attempt_count),last_error:reason,lease_token:null,lease_until:null});
    if(saved.error)logFailure(row,"retry_write_failed");
   }catch{logFailure(row,"retry_write_failed");}
  }
 };
 let cursor=0;
 await Promise.all(Array.from({length:Math.min(4,rows.length)},async()=>{
  while(cursor<rows.length){const row=rows[cursor++];await processRow(row);}
 }));
 return resolved;
}
