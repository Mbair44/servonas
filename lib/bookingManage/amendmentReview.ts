import type {SupabaseClient} from "@supabase/supabase-js";

/** Review guidance only. The commit RPC remains the authority under the financial lock. */
export function amendmentReviewReasons(input:{
 jobStatus:string|null;operations:Array<{status:string}>;invoices:Array<{status:string;currency:string;amount_paid_cents:number;amount_refunded_cents:number}>;
 returnReceipts:Array<{outcome:string}>;returnHold:boolean;refundIntents:Array<{status:string}>;complete:boolean;
}){
 const reasons:string[]=[];
 if(!input.complete)reasons.push("Financial or custody evidence is unavailable.");
 if(input.jobStatus!=="scheduled"||input.operations.some(o=>o.status!=="scheduled")||input.returnReceipts.length||input.returnHold)
  reasons.push("Dispatch or physical custody requires separate operational review.");
 const invoices=input.invoices.filter(i=>i.status!=="void");
 if(invoices.length>1||invoices.some(i=>i.status!=="draft"||i.currency!=="USD"||i.amount_paid_cents!==0||i.amount_refunded_cents!==0))
  reasons.push("Issued or paid invoices require a reviewed invoice adjustment.");
 if(input.refundIntents.some(i=>["pending","processing","unknown","manual_review"].includes(i.status)))
  reasons.push("An existing refund intent requires financial review.");
 return reasons;
}

export async function loadAmendmentReview(db:SupabaseClient,businessId:string,bookingId:string,jobId:string|null){
 const [job,operations,invoices,receipts,hold,refunds]=await Promise.all([
  jobId?db.from("jobs").select("status").eq("business_id",businessId).eq("id",jobId).maybeSingle():Promise.resolve({data:null,error:null}),
  db.from("rental_operations").select("status").eq("business_id",businessId).eq("booking_id",bookingId),
  jobId?db.from("invoices").select("status,currency,amount_paid_cents,amount_refunded_cents").eq("business_id",businessId)
   .eq("job_id",jobId).eq("is_deleted",false):Promise.resolve({data:[],error:null}),
  db.from("rental_return_receipts").select("outcome").eq("business_id",businessId).eq("booking_id",bookingId),
  db.from("rental_return_holds").select("booking_id").eq("business_id",businessId).eq("booking_id",bookingId).maybeSingle(),
  db.from("booking_amendment_refund_intents").select("status").eq("business_id",businessId).eq("booking_id",bookingId)
 ]);
 return amendmentReviewReasons({jobStatus:job.data?.status??null,operations:operations.data??[],invoices:invoices.data??[],
  returnReceipts:receipts.data??[],returnHold:Boolean(hold.data),refundIntents:refunds.data??[],
  complete:![job,operations,invoices,receipts,hold,refunds].some(x=>x.error)});
}
