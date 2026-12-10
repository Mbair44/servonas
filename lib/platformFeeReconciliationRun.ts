import type {SupabaseClient} from "@supabase/supabase-js";
import type Stripe from "stripe";

export async function reconcileScheduledWork(input:{db:SupabaseClient;stripe:Stripe;reconcileFees:(db:SupabaseClient,stripe:Stripe,limit:number)=>Promise<Record<string,unknown>>;reconcileMixed:(db:SupabaseClient)=>Promise<Record<string,unknown>>}){
 const [fees,mixedCheckout]=await Promise.all([
  input.reconcileFees(input.db,input.stripe,50),
  input.reconcileMixed(input.db).catch(()=>({error:"Mixed checkout recovery was unavailable."}))
 ]);
 return {...fees,mixedCheckout};
}
