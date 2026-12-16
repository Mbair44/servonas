import type {SupabaseClient} from "@supabase/supabase-js";

/** #116/#39 must supply approved line allocations after the refund succeeds.
 * Amounts follow the original Stripe line's inclusive/exclusive behavior.
 * A refund spanning multiple tax transactions requires accounting review.
 */
export async function allocateSuccessfulRefundTax(db:SupabaseClient,input:{
 businessId:string;refundId:string;originalJobId:string;
 lines:Array<{reference:string;amountCents:number;taxCents:number}>;nonTaxCents:number;
}){
 const result=await db.rpc("allocate_forward_tax_refund",{
  p_business_id:input.businessId,p_refund_id:input.refundId,p_original_job_id:input.originalJobId,
  p_lines:input.lines,p_non_tax_cents:input.nonTaxCents,
 });
 if(result.error)throw new Error(`Tax refund allocation rejected (${result.error.code??"unknown"})`);
}
