import type {SupabaseClient} from "@supabase/supabase-js";
import {stripeClient} from "./stripeConnect";
import {deliverMixedCheckoutFulfillment} from "./mixedCheckoutFulfillment";
import {reconcileMixedStripeSession,recordMixedReview,releaseMixedCheckout} from "./mixedCheckoutFinalization";
import type {MixedPaymentState} from "./mixedCheckoutPaymentRecovery";

export async function reconcileMixedCheckouts(db:SupabaseClient){
 const now=new Date().toISOString();
 const stale=new Date(Date.now()-3600_000).toISOString();
 const [fulfillment,attempts]=await Promise.all([
  db.from("mixed_checkout_payment_state").select("business_id,booking_id").eq("status","finalized").is("resolution_reason",null)
   .lte("fulfillment_retry_at",now).order("fulfillment_retry_at").limit(20),
  db.from("mixed_checkout_payment_state").select("*").in("status",["ready","submitted","session_attached","paid_review","terminal_review"])
   .lte("created_at",stale).or(`next_reconcile_at.is.null,next_reconcile_at.lte.${now}`).order("created_at").limit(20),
 ]);
 if(fulfillment.error||attempts.error)throw Error("Mixed checkout recovery queue could not be read.");
 let fulfilled=0,reviewed=0,failed=0;
 for(const row of fulfillment.data??[]){
  try{if(await deliverMixedCheckoutFulfillment(db,{businessId:row.business_id,bookingId:row.booking_id}))fulfilled++;}
  catch{failed++;}
 }
 for(const attempt of (attempts.data??[]) as MixedPaymentState[]){
  const scope={businessId:attempt.business_id,bookingId:attempt.booking_id};
  try{
   if(attempt.status==="ready")await releaseMixedCheckout(db,scope,{reason:"never_submitted"});
   else if(attempt.session_id&&attempt.account_id){
    await reconcileMixedStripeSession(db,stripeClient(),attempt,attempt.account_id,attempt.session_id);
   }else{
    // There is no proof that Stripe did not create a session. Older unresolved
    // requests may not submit a new chargeable request with any key.
    await recordMixedReview(db,scope,"session_creation_unknown");
   }
   reviewed++;
  }catch{failed++;}
 }
 return {fulfilled,reviewed,failed};
}
