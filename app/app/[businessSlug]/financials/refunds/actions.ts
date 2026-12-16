"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {requireWorkspaceCapability} from "@/lib/workspace";
import {parseRefundReviewForm} from "@/lib/financial/refundReview";

export async function submitRefundReview(slug:string,bookingId:string,operation:"request"|"approve"|"withdraw",form:FormData){
 const {supabase,role}=await requireWorkspaceCapability(slug,"invoices");
 const {business,isPlatformAdmin}=await requireWorkspaceCapability(slug,"invoices");
 const path=`/app/${encodeURIComponent(slug)}/financials/refunds/${encodeURIComponent(bookingId)}`;
 if(isPlatformAdmin||!["owner","admin"].includes(role))redirect(`${path}?error=Owner%20or%20admin%20required`);
 let error:string|null=null;
 try{
  if(operation==="request"){
   const input=parseRefundReviewForm(form);
   const {data:payment}=await supabase.from("payments").select("booking_id,job_id").eq("business_id",business.id).eq("id",input.paymentId).maybeSingle();
   const {data:booking}=await supabase.from("bookings").select("id,job_id").eq("business_id",business.id).eq("id",bookingId).maybeSingle();
   if(!payment||!booking||!(payment.booking_id===booking.id||(!payment.booking_id&&payment.job_id&&payment.job_id===booking.job_id)))throw Error("Payment does not belong to this booking.");
   // The database independently verifies payment ownership and amount.
   const {error:e}=await supabase.rpc("request_refund_review",{
    p_business:business.id,p_payment:input.paymentId,p_amount:input.amountCents,p_reason:input.reason,
    p_key:input.key,p_confirm:input.confirmed,p_tax_job:input.taxJobId,p_lines:input.lines,
    p_non_tax:input.nonTaxCents,p_amendment:input.amendmentId,
   });
   if(e)throw Error(e.message);
  }else{
   const id=String(form.get("requestId")??"");
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw Error("Invalid request.");
   const {data:record,error:lookup}=await supabase.from("refund_review_requests").select("payment_id").eq("business_id",business.id).eq("id",id).maybeSingle();
   if(lookup||!record)throw Error("Request unavailable.");
   const {data:payment}=await supabase.from("payments").select("booking_id,job_id").eq("business_id",business.id).eq("id",record.payment_id).maybeSingle();
   const {data:booking}=await supabase.from("bookings").select("id,job_id").eq("business_id",business.id).eq("id",bookingId).maybeSingle();
   if(!payment||!booking||!(payment.booking_id===booking.id||(!payment.booking_id&&payment.job_id&&payment.job_id===booking.job_id)))throw Error("Request does not belong to this booking.");
   const {error:e}=await supabase.rpc(operation==="approve"?"approve_refund_review":"withdraw_refund_review",{
    p_business:business.id,p_request:id,p_confirm:form.get("confirm")==="yes",
   });
   if(e)throw Error(e.message);
  }
 }catch(e){error=e instanceof Error?e.message:"Refund review unavailable.";}
 if(error)redirect(`${path}?error=${encodeURIComponent(error)}`);
 revalidatePath(path);
 redirect(`${path}?saved=1`);
}
