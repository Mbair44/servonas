import {getSupabaseAdmin} from "../lib/supabaseAdmin";
import {planBookingCommunicationRecovery} from "../lib/communications/bookingRecoveryPlan";

async function main(){
 const execute=process.argv.includes("--execute");
 if(process.argv.slice(2).some(arg=>!["--execute","--confirm-job=158"].includes(arg)))throw Error("Unknown argument.");
 if(execute && (!process.argv.includes("--confirm-job=158") || process.env.BOOKING_COMMUNICATION_RECOVERY_APPROVED!=="job:158"))
  throw Error("Execution requires --confirm-job=158 and BOOKING_COMMUNICATION_RECOVERY_APPROVED=job:158 after approval.");
 const db=getSupabaseAdmin();
 if(!db)throw Error("Supabase admin configuration is unavailable.");
 if(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname!=="epmnvizlyhftbqoomiql.supabase.co")
  throw Error("This recovery is restricted to the production project.");
 const jobs=await db.from("jobs").select("id,business_id").eq("job_number",158);
 if(jobs.error)throw Error("Job lookup failed.");
 const matches=[];
 for(const job of jobs.data??[]){
  const b=await db.from("bookings").select("id,business_id,customer_id,status,amount_paid_cents,paid_at,sms_consent")
   .eq("job_id",job.id).eq("business_id",job.business_id).eq("booking_number",188).maybeSingle();
  if(b.error)throw Error("Booking lookup failed.");
  if(!b.data)continue;
  const business=await db.from("businesses").select("name,slug").eq("id",job.business_id).single();
  if(business.error)throw Error("Business lookup failed.");
  if(business.data.name==="Copper State Bounce")matches.push({job,booking:b.data,business:business.data});
 }
 if(matches.length!==1)throw Error("Expected exactly one matching job, booking and business.");
 const {job,booking,business}=matches[0];
 const [customer,events]=await Promise.all([
  db.from("customers").select("phone_normalized,sms_consent_status").eq("id",booking.customer_id).eq("business_id",job.business_id).maybeSingle(),
  db.from("job_communication_events").select("channel,template_key,status,provider_message_id").eq("job_id",job.id),
 ]);
 if(customer.error||events.error||!customer.data)throw Error("Communication or customer lookup failed.");
 const phone=customer.data.phone_normalized;
 const ledger=phone?await db.from("customer_sms_consents").select("status").eq("business_id",job.business_id).eq("phone_e164",phone).maybeSingle():{data:null,error:null};
 if(ledger.error)throw Error("SMS consent lookup failed.");
 const plan=planBookingCommunicationRecovery({status:booking.status,amountPaid:booking.amount_paid_cents,paidAt:booking.paid_at,
  smsConsent:booking.sms_consent,phone,customerConsent:customer.data.sms_consent_status,ledgerConsent:ledger.data?.status,events:events.data??[]});
 console.log(JSON.stringify({job:158,booking:188,mode:execute?"execute":"dry-run",plan},null,2));
 if(!execute)return;
 if(process.env.EMAIL_DELIVERY_MODE!=="live" || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM)
  throw Error("Live email delivery must be explicitly configured.");
 const kinds=plan.filter(item=>item.eligible).map(item=>item.kind);
 if(!kinds.length)return;
 const {deliverPaidBookingCommunications}=await import("../lib/communications/paidBookingCommunications");
 const results=await deliverPaidBookingCommunications({businessId:job.business_id,bookingId:booking.id,jobId:job.id,businessSlug:business.slug,kinds});
 console.log(JSON.stringify({results},null,2));
 if(results.some(result=>!result.ok))process.exitCode=1;
}
main().catch(error=>{console.error(error instanceof Error?error.message:"Recovery failed.");process.exitCode=1;});
