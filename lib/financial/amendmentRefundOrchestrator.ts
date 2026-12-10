import {processAmendmentRefundIntent,type AmendmentRefundWorkerDeps} from "./amendmentRefundWorker";

export async function recoverAmendmentRefundIntents(deps:AmendmentRefundWorkerDeps,input:{businessId:string;limit?:number;now?:Date}){
 const now=input.now??new Date(),limit=Math.min(Math.max(input.limit??25,1),100);
 const {data,error}=await deps.db.from("booking_amendment_refund_intents").select("id,business_id,status,updated_at").eq("business_id",input.businessId).in("status",["pending","processing"]).lt("updated_at",new Date(now.getTime()-5*60_000).toISOString()).order("updated_at").limit(limit);
 if(error)throw new Error("Refund recovery queue unavailable.");
 let processed=0,manualReview=0,failed=0;
 for(const intent of data??[]){try{const result=await processAmendmentRefundIntent(deps,{businessId:input.businessId,intentId:intent.id});processed++;if(result.status==="manual_review")manualReview++;if(result.status==="failed")failed++;}catch{failed++;}}
 return {processed,manualReview,failed};
}
