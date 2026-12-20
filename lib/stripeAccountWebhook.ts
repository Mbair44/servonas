import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {refreshMappedStripeAccount} from "./turnkeyStripeConnect";

export async function processStripeAccountEvent(db:SupabaseClient,stripe:Stripe,eventId:string,accountId:string,hash:string){
 const {data:claim,error}=await db.rpc("claim_stripe_account_event",{p_event:eventId,p_account:accountId,p_hash:hash});
 if(error||!claim)return 500;
 if(claim==="done")return 200;
 if(claim!=="claimed")return 503;
 const finish=async(status:"processed"|"ignored"|"failed",metadata:Record<string,string>)=>{
  const {error}=await db.from("payment_webhook_events").update({
   processing_status:status,processed_at:status==="failed"?null:new Date().toISOString(),
   last_error:status==="failed"?"Account reconciliation failed.":null,safe_metadata:metadata,
  }).eq("provider","stripe").eq("provider_event_id",eventId);
  return !error;
 };
 try{
  const {data:account,error:lookupError}=await db.from("business_payment_accounts").select("business_id")
   .eq("provider","stripe").eq("provider_account_id",accountId).maybeSingle();
  if(lookupError)throw new Error("Account lookup failed");
  if(!account)return await finish("ignored",{reason:"account_not_registered"})?200:500;
  // Retrieve current state rather than applying potentially out-of-order event data.
  await refreshMappedStripeAccount(db,stripe,account.business_id,accountId);
  return await finish("processed",{business_id:account.business_id})?200:500;
 }catch{
  await finish("failed",{reason:"account_reconciliation_failed"});
  return 500;
 }
}
