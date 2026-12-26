"use server";

import {assertLegacyBookingChange} from "@/lib/rentalBookingPresentation";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {canManageBusiness} from "@/lib/access";
import {stripeClient} from "@/lib/stripeConnect";
import type {MixedPaymentState} from "@/lib/mixedCheckoutPaymentRecovery";
import {reconcileMixedStripeSession,releaseMixedCheckout,verifyMixedRefundResolution} from "@/lib/mixedCheckoutFinalization";
import {revalidatePath} from "next/cache";
import {canManageFinancials as canManageCustomers} from "@/lib/access";
import {requireFinancialWorkspaceCapability} from "@/lib/workspace";
import {isCancellationReason} from "@/lib/financial/reconciliationResolution";
import {verifyBookingStripePayment} from "@/lib/financial/stripeReconciliation";

const page=(slug:string)=>`/app/${slug}/financials/reconciliation`;
const message=(error:unknown)=>error instanceof Error?error.message:"Unable to complete the reconciliation action.";

export async function cancelReconciliationBooking(slug:string,input:{bookingId:string;reason:string;note?:string;issueType?:string;isTest?:boolean}){
 const {supabase,business,role}=await requireFinancialWorkspaceCapability(slug,"invoices");
 if(!canManageCustomers(role))return {ok:false,error:"You do not have permission to resolve reconciliation issues."};
 try{await assertLegacyBookingChange(supabase,business.id,input.bookingId);}catch(error){return {ok:false,error:message(error)};}
 if(!isCancellationReason(input.reason))return {ok:false,error:"Choose a valid cancellation reason."};
 const {error}=await supabase.rpc("resolve_reconciliation_booking_cancellation",{p_business_id:business.id,p_booking_id:input.bookingId,p_reason:input.reason,p_note:input.note?.trim()||null,p_is_test:Boolean(input.isTest),p_issue_type:input.issueType||null});
 if(error)return {ok:false,error:message(error)};
 revalidatePath(page(slug));
 return {ok:true};
}

export async function documentReconciliationException(slug:string,input:{bookingId?:string|null;invoiceId?:string|null;paymentId?:string|null;issueType?:string;reason:string;note:string;differenceCents:number}){
 const {supabase,business,role}=await requireFinancialWorkspaceCapability(slug,"invoices");
 if(!canManageCustomers(role))return {ok:false,error:"You do not have permission to document reconciliation issues."};
 if(!input.reason.trim()||!input.note.trim())return {ok:false,error:"A reason and note are required."};
 const {error}=await supabase.rpc("document_reconciliation_exception",{p_business_id:business.id,p_booking_id:input.bookingId||null,p_invoice_id:input.invoiceId||null,p_payment_id:input.paymentId||null,p_issue_type:input.issueType||null,p_reason:input.reason.trim(),p_note:input.note.trim(),p_difference_cents:Math.trunc(input.differenceCents)});
 if(error)return {ok:false,error:message(error)};
 revalidatePath(page(slug));
 return {ok:true};
}

export async function verifyReconciliationStripePayment(slug:string,bookingId:string,paymentIntentId?:string|null){
 const {supabase,business,role}=await requireFinancialWorkspaceCapability(slug,"invoices");
 if(!canManageCustomers(role))return {ok:false,error:"You do not have permission to verify Stripe payments."};
 try{await assertLegacyBookingChange(supabase,business.id,bookingId);return {ok:true,verification:await verifyBookingStripePayment(supabase,{businessId:business.id,bookingId,paymentIntentId})};}
 catch(error){return {ok:false,error:message(error)};}
}


export async function resolveMixedRecovery(slug:string,bookingId:string,operation:"cancel"|"verify_refund"|"recover_session",form:FormData){
 const {business,role,user}=await requireFinancialWorkspaceCapability(slug,"invoices");
 if(!canManageBusiness(role))throw Error("Only a workspace administrator can resolve mixed checkouts.");
 const db=getSupabaseAdmin();
 if(!db)throw Error("Mixed checkout recovery is unavailable.");
 try{
  if(operation==="cancel")await releaseMixedCheckout(db,{businessId:business.id,bookingId},{reason:"staff_cancelled",actor:user.id});
  else if(operation==="verify_refund")await verifyMixedRefundResolution(db,stripeClient(),{businessId:business.id,bookingId},user.id);
  else if(operation==="recover_session"){
   const session=String(form.get("sessionId")??"").trim();
   if(!/^cs_(?:test|live)_[A-Za-z0-9_]+$/.test(session))throw Error("Enter a valid Stripe Checkout session ID.");
   const {data:attempt,error}=await db.from("mixed_checkout_payment_state").select("*")
    .eq("business_id",business.id).eq("booking_id",bookingId).maybeSingle();
   if(error||!attempt?.account_id||!["submitted","session_attached","paid_review","terminal_review","released"].includes(attempt.status))
    throw Error("This booking is unavailable for Stripe session recovery.");
   await reconcileMixedStripeSession(db,stripeClient(),attempt as MixedPaymentState,attempt.account_id,session);
  }else throw Error("Unsupported mixed recovery operation.");
 }catch(error){
  const {redirect}=await import("next/navigation");
  redirect(`${page(slug)}/${bookingId}?recoveryError=${encodeURIComponent(message(error))}`);
 }
 revalidatePath(page(slug));
 revalidatePath(`${page(slug)}/${bookingId}`);
}
