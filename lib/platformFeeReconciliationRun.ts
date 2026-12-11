import type {SupabaseClient} from "@supabase/supabase-js";
import type Stripe from "stripe";
import {recoverAllAmendmentRefundIntents} from "./financial/amendmentRefundOrchestrator";
import {stripeAmendmentRefundProvider} from "./financial/stripeAmendmentRefundProvider";

export async function reconcileScheduledWork(input:{db:SupabaseClient;stripe:Stripe;reconcileFees:(db:SupabaseClient,stripe:Stripe,limit:number)=>Promise<Record<string,unknown>>;reconcileMixed:(db:SupabaseClient)=>Promise<Record<string,unknown>>}){
 const [fees,mixedCheckout]=await Promise.all([
  input.reconcileFees(input.db,input.stripe,50),
  input.reconcileMixed(input.db).catch(()=>({error:"Mixed checkout recovery was unavailable."}))
 ]);
 const amendmentRefunds=process.env.TICKET39_REFUND_EXECUTION_ENABLED==="true"?await recoverAllAmendmentRefundIntents({db:input.db as any,providerFactory:stripeAmendmentRefundProvider},{limitPerBusiness:25}).catch(()=>({error:"Amendment refund recovery was unavailable."})): {disabled:true};
 return {...fees,mixedCheckout,amendmentRefunds};
}
