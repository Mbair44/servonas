import type {SupabaseClient} from "@supabase/supabase-js";
import {canUseFinancialControls} from "./actionAuthorization";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";

/** A UI hint only. The payment claim rechecks authorization and balance. */
export async function completionCollectionAvailable(businessId:string,jobId:string,role:string|undefined,session:SupabaseClient):Promise<boolean>{
 if(!await canUseFinancialControls(session,businessId,role))return false;
 const db=getSupabaseAdmin();
 if(!db)return false;
 const {data:booking,error}=await db.from("bookings").select("id,balance_due_cents,final_payment_authorized_at,stripe_customer_id,stripe_payment_method_id")
  .eq("business_id",businessId).eq("job_id",jobId).maybeSingle();
 if(error)return false;
 if(booking)return Number(booking.balance_due_cents)>0&&Boolean(booking.final_payment_authorized_at&&booking.stripe_customer_id&&booking.stripe_payment_method_id);
 const {data:invoice,error:invoiceError}=await db.from("invoices").select("customer_id,balance_due_cents,status")
  .eq("business_id",businessId).eq("job_id",jobId).eq("is_deleted",false).maybeSingle();
 if(invoiceError)return false;
 let customerId=invoice?.customer_id;
 if(invoice){
  if(Number(invoice.balance_due_cents)<=0||!["draft","ready","sent","viewed","partially_paid","overdue"].includes(invoice.status))return false;
 }else{
  const {data:job,error:jobError}=await db.from("jobs").select("customer_id,total_amount,payment_status")
   .eq("business_id",businessId).eq("id",jobId).eq("is_deleted",false).maybeSingle();
  if(jobError||!job?.customer_id||Number(job.total_amount)<=0||job.payment_status==="paid")return false;
  customerId=job.customer_id;
 }
 const {data:profile}=await db.from("customer_billing_profiles").select("autopay_enabled,provider_customer_id,default_payment_method_id")
  .eq("business_id",businessId).eq("customer_id",customerId).maybeSingle();
 if(!profile?.autopay_enabled||!profile.provider_customer_id||!profile.default_payment_method_id)return false;
 const {data:method}=await db.from("customer_payment_methods").select("id,provider_payment_method_id")
  .eq("business_id",businessId).eq("id",profile.default_payment_method_id).eq("status","active").maybeSingle();
 return Boolean(method?.provider_payment_method_id);
}
