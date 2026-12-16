import type {SupabaseClient} from "@supabase/supabase-js";
import {allocateSuccessfulRefundTax} from "./refundAllocation";
import type {RefundTaxLine} from "@/lib/financial/refundReview";

/** Safe to retry after #8 posts the original transaction. Does not call Stripe. */
export async function allocateReviewedRefundTax(db:SupabaseClient,businessId:string,refundId:string){
 const {data:r,error}=await db.from("refund_review_requests")
  .select("original_tax_job_id,tax_lines,non_tax_cents,status,payment_refunds!inner(status)")
  .eq("business_id",businessId).eq("refund_id",refundId).maybeSingle();
 if(error)throw Error("Refund review lookup failed.");
 if(!r||r.status!=="approved"||!r.original_tax_job_id)return "not_applicable" as const;
 const refund=Array.isArray(r.payment_refunds)?r.payment_refunds[0]:r.payment_refunds;
 if(refund?.status!=="succeeded")return "waiting_for_refund" as const;
 const {data:original,error:originalError}=await db.from("stripe_tax_lifecycle_jobs").select("status")
  .eq("business_id",businessId).eq("id",r.original_tax_job_id).maybeSingle();
 if(originalError)throw Error("Original tax lookup failed.");
 if(original?.status!=="posted")return "waiting_for_original" as const;
 await allocateSuccessfulRefundTax(db,{businessId,refundId,originalJobId:r.original_tax_job_id,
  lines:r.tax_lines as RefundTaxLine[],nonTaxCents:Number(r.non_tax_cents)});
 return "allocated" as const;
}

/** Retry only succeeded refunds whose #8 job is still waiting for allocation. */
export async function allocateReadyReviewedRefunds(db:SupabaseClient,limit=50){
 const {data:jobs,error}=await db.rpc("ready_reviewed_refund_tax",{p_limit:limit});
 if(error)throw Error("Refund tax queue unavailable.");
 const counts={allocated:0,waiting:0,review:0};
 for(const job of jobs??[]){
  try{
   const result=await allocateReviewedRefundTax(db,job.business_id,job.refund_id);
   if(result==="allocated")counts.allocated++;else counts.waiting++;
  }catch{counts.review++;}
 }
 return counts;
}
