import {processPendingUpdatedConfirmations} from "@/lib/bookingManage/updatedConfirmationWorker";
import {withReleaseDrain} from "@/lib/releaseDrain";
import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {sendInvoiceFinancialEmail} from "@/lib/communications/invoiceEmailService";
import {calculateClosedMessagingPeriods,reconcileTenantMessageUsage} from "@/lib/twilio/messageUsage";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
export const runtime="nodejs";
async function runOriginal(request:Request){
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 const revenueAttribution={inserted:0,issues:0,error:undefined as string|undefined};
 try{const {data,error:attributionError}=await db.rpc("reconcile_revenue_events",{p_business_id:null,p_limit:1000});if(attributionError)throw attributionError;revenueAttribution.inserted=Number(data?.inserted??0);revenueAttribution.issues=Number(data?.issues??0);}catch(error){revenueAttribution.error="Revenue attribution reconciliation failed";console.error("Revenue attribution reconciliation failed",{errorName:error instanceof Error?error.name:"unknown"});}
 const {data:expiredPaymentRequests,error:expirationError}=await db.rpc("expire_due_assisted_payment_requests",{p_limit:100});if(expirationError)console.error("Assisted payment-request expiration failed",{code:expirationError.code});
 const today=new Date().toISOString().slice(0,10);
 const {data,error}=await db.from("invoices").select("id,business_id").lt("due_date",today).in("status",["sent","viewed","partially_paid"]).eq("is_deleted",false).limit(500);
 if(error){console.error("Overdue invoice scan failed",{code:error.code});return NextResponse.json({error:"Scan failed"},{status:500});}
 let processed=0;
 for(const invoice of data??[]){
  const {data:updated,error:updateError}=await db.from("invoices").update({status:"overdue"}).eq("id",invoice.id).eq("business_id",invoice.business_id).in("status",["sent","viewed","partially_paid"]).select("id").maybeSingle();
  if(updateError){console.error("Overdue invoice update failed",{code:updateError.code,invoiceId:invoice.id});continue;}
  if(updated){await db.from("invoice_events").insert({business_id:invoice.business_id,invoice_id:invoice.id,event_type:"overdue"});await sendInvoiceFinancialEmail(invoice.id,"invoice_overdue");processed++;}
 }
 // Collection belongs exclusively to the explicit job-completion flow. This
 // daily worker may reconcile and notify, but must never initiate an off-session
 // booking charge from an overdue schedule or a historical balance.
 const scheduledBalancesProcessed=0;
 let twilioUsage:{reconciliation?:unknown;billingPeriods?:unknown;error?:string}={};try{twilioUsage.reconciliation=await reconcileTenantMessageUsage(100);twilioUsage.billingPeriods=await calculateClosedMessagingPeriods();}catch(error){twilioUsage={error:"Twilio usage maintenance failed"};console.error("Twilio usage maintenance failed",{errorName:error instanceof Error?error.name:"unknown"});}
 const websiteManagement={snapshots:0,error:undefined as string|undefined};
 try{const {data:managed,error:managedError}=await db.from("business_website_management").select("business_id,enabled,monthly_cost_cents");if(managedError)throw managedError;const rows=(managed??[]).map(row=>({business_id:row.business_id,billing_period_start:`${today.slice(0,7)}-01`,managed:row.enabled,cost_cents:row.enabled?row.monthly_cost_cents:0,updated_at:new Date().toISOString()}));if(rows.length){const {error:snapshotError}=await db.from("business_website_management_periods").upsert(rows,{onConflict:"business_id,billing_period_start"});if(snapshotError)throw snapshotError;}websiteManagement.snapshots=rows.length;}catch(error){websiteManagement.error="Website management snapshot failed";console.error("Website management snapshot failed",{errorName:error instanceof Error?error.name:"unknown"});}
 let updatedConfirmations=0;
 try{updatedConfirmations=await processPendingUpdatedConfirmations(db);}catch{console.error("Updated confirmation queue requires review");}
 return NextResponse.json({ok:true,processed,updatedConfirmations,scheduledBalancesProcessed,expiredPaymentRequests:expirationError?0:Number(expiredPaymentRequests??0),revenueAttribution,twilioUsage,websiteManagement});
}

export async function GET(request:Request){return withReleaseDrain(request,"financial",()=>runOriginal(request))}
