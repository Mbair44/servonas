import {withReleaseDrain} from "@/lib/releaseDrain";
import {NextResponse} from "next/server";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {processCompletedJobBilling} from "@/lib/financial/recurringBilling";

export const runtime="nodejs";
async function runOriginal(request:Request){
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 // No work until explicitly enabled for a single tenant.
 const business=process.env.JIRA136_REAUTH_BUSINESS_ID,db=getSupabaseAdmin();
 if(process.env.JIRA136_REAUTH_ENABLED!=="true"||!business||!db)return NextResponse.json({processed:0});
 const {data,error}=await db.from("booking_payment_authorizations")
  .select("booking_id,bookings!inner(job_id,status,final_payment_authorization_version,balance_charge_scheduled_for,jobs!bookings_job_id_fkey!inner(status))")
  .eq("business_id",business).eq("status","authorized").lte("charge_at",new Date().toISOString())
  .eq("bookings.final_payment_authorization_version","jira136_reauth_v1").gt("bookings.balance_due_cents",0)
  .eq("bookings.jobs.status","completed").limit(50);
 if(error)return NextResponse.json({error:"Collection scan unavailable"},{status:503});
 let processed=0,review=0;
 for(const row of data??[]){
  const booking=(row as any).bookings,jobId=booking?.job_id;
  if(!jobId){review++;continue;}
  try{
   // Reuse the canonical invoice, ledger, operation claim and Stripe idempotency.
   // The database rechecks consent and amount at provider-pending transition.
   const result=await processCompletedJobBilling(jobId,{force:true,completionCollection:"charge"});
   if(result.action==="paid")processed++;else review++;
  }catch{review++;}
 }
 return NextResponse.json({processed,review});
}

export async function GET(request:Request){return withReleaseDrain(request,"booking-authorized-collection",()=>runOriginal(request))}
