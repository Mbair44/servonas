import {canonicalFinancialEmailEvent,paymentReceiptEvents,renderPaymentReceipt} from "./paymentReceipt";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {formatCents} from "@/lib/financial/priceBook";
export type FinancialEmailEvent="invoice_sent"|"invoice_viewed"|"payment_link_sent"|"payment_succeeded"|"payment_failed"|"partial_payment"|"invoice_paid"|"invoice_overdue"|"refund_issued"|"receipt_sent";
const esc=(v:string)=>v.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export async function sendInvoiceFinancialEmail(invoiceId:string,event:FinancialEmailEvent,options:{paymentId?:string;refundId?:string;publicUrl?:string;forceResend?:boolean}={}){
 event=canonicalFinancialEmailEvent(event);
 const db=getSupabaseAdmin();if(!db)return {ok:false};
 const {data:i,error}=await db.from("invoices").select("id,business_id,job_id,customer_id,invoice_number,subtotal_cents,discount_total_cents,tax_total_cents,fee_total_cents,grand_total_cents,currency,amount_paid_cents,amount_refunded_cents,balance_due_cents,businesses(name,email),customers!invoices_customer_fk(first_name,last_name,email)").eq("id",invoiceId).maybeSingle();
 if(error||!i){console.error("Financial email invoice lookup failed",{invoiceId,event,code:error?.code});return {ok:false};}
 const business=Array.isArray(i.businesses)?i.businesses[0]:i.businesses,customer=Array.isArray(i.customers)?i.customers[0]:i.customers;
 const {data:billingProfile}=customer?await db.from("customer_billing_profiles").select("billing_email").eq("business_id",i.business_id).eq("customer_id",i.customer_id).maybeSingle():{data:null};
 const recipient=event==="invoice_viewed"?business?.email:(billingProfile?.billing_email||customer?.email);
 if(!recipient)return {ok:true,skipped:true};
 const {data:payment}=options.paymentId?await db.from("payments").select("amount_cents,payment_method_type,paid_at,received_at,created_at").eq("id",options.paymentId).eq("business_id",i.business_id).maybeSingle():{data:null};
 if(event==="receipt_sent"&&(!options.paymentId||!payment))return {ok:false};
 const {data:refund}=options.refundId?await db.from("payment_refunds").select("amount_cents,reason,completed_at").eq("id",options.refundId).eq("business_id",i.business_id).maybeSingle():{data:null};
 if(event==="receipt_sent"&&options.paymentId&&!options.forceResend){
  const {data:delivered,error:dedupeError}=await db.from("financial_notification_events").select("id").eq("business_id",i.business_id).eq("invoice_id",invoiceId).eq("payment_id",options.paymentId).in("event_type",paymentReceiptEvents).in("status",["sent","queued"]).limit(1);
  if(dedupeError)return {ok:false};
  if(delivered?.length)return {ok:true,duplicate:true};
 }
 let existingQuery=db.from("financial_notification_events").select("id,status").eq("invoice_id",invoiceId).eq("event_type",event);
 existingQuery=options.paymentId?existingQuery.eq("payment_id",options.paymentId):existingQuery.is("payment_id",null);
 existingQuery=options.refundId?existingQuery.eq("refund_id",options.refundId):existingQuery.is("refund_id",null);
 const {data:existing}=await existingQuery.maybeSingle();
 if(existing&&["sent","queued"].includes(existing.status)&&!options.forceResend)return {ok:true,duplicate:true};
 const {data:mixedDocument}=i.job_id?await db.from("invoice_events").select("id").eq("business_id",i.business_id)
  .eq("invoice_id",invoiceId).eq("metadata->>source","mixed_booking_snapshot").limit(1).maybeSingle():{data:null};
 const {data:mixedLines,error:mixedLinesError}=mixedDocument?await db.from("invoice_line_items").select("name_snapshot,description_snapshot,quantity,unit_price_cents")
  .eq("business_id",i.business_id).eq("invoice_id",invoiceId).order("sort_order"):{data:null,error:null};
 if(mixedLinesError)return {ok:false};
 const rentalLines=mixedLines?.flatMap(line=>[`${line.quantity} × ${line.name_snapshot} at ${formatCents(line.unit_price_cents,i.currency)}`,line.description_snapshot].filter((value):value is string=>Boolean(value)));
 const mixedTotals=mixedDocument?[
  `Rental subtotal: ${formatCents(i.subtotal_cents,i.currency)}`,`Discount: ${formatCents(i.discount_total_cents,i.currency)}`,
  `Delivery: ${formatCents(i.fee_total_cents,i.currency)}`,`Sales tax: ${formatCents(i.tax_total_cents,i.currency)}`,
  `Invoice total: ${formatCents(i.grand_total_cents,i.currency)}`,
  `Payment received: ${formatCents(i.amount_paid_cents-i.amount_refunded_cents,i.currency)}`,
 ]:[];
 const labels:Record<FinancialEmailEvent,string>={invoice_sent:"Invoice sent",invoice_viewed:"Invoice viewed",payment_link_sent:"Payment link",payment_succeeded:"Payment received",payment_failed:"Payment failed",partial_payment:"Partial payment received",invoice_paid:"Invoice paid",invoice_overdue:"Invoice overdue",refund_issued:"Refund issued",receipt_sent:"Payment receipt"};
 const lines=[labels[event],`Business: ${business?.name||"Servonas"}`,`Customer: ${customer?.first_name||""} ${customer?.last_name||""}`.trim(),`Invoice: ${i.invoice_number}`,...(rentalLines??[]),...mixedTotals,payment?`Payment date: ${payment.paid_at||payment.received_at||payment.created_at}`:null,payment?`Payment amount: ${formatCents(payment.amount_cents,i.currency)}`:null,payment?`Payment method: ${(payment.payment_method_type||"card").replaceAll("_"," ")}`:null,`Remaining balance: ${formatCents(i.balance_due_cents,i.currency)}`,refund?`Refund: ${formatCents(refund.amount_cents,i.currency)} — ${refund.reason}`:null,options.publicUrl?`Secure invoice link: ${options.publicUrl}`:null].filter(Boolean) as string[];
 const receipt=event==="receipt_sent"&&payment?renderPaymentReceipt({businessName:business?.name||"Servonas",customerName:customer?.first_name||"there",invoiceNumber:i.invoice_number,amountCents:Math.max(0,Number(i.amount_paid_cents??0)-Number(i.amount_refunded_cents??0)),balanceCents:i.balance_due_cents,currency:i.currency,rentalLines,paidAt:payment.paid_at||payment.received_at||payment.created_at,method:payment.payment_method_type}):null;
 const key=process.env.RESEND_API_KEY?.trim(),from=process.env.EMAIL_FROM?.trim();
 const payload={business_id:i.business_id,invoice_id:invoiceId,payment_id:options.paymentId??null,refund_id:options.refundId??null,event_type:event,recipient_email:recipient,status:key&&from?"queued":"failed",error_message:key&&from?null:"Email delivery is not configured."};
 const saved=existing?await db.from("financial_notification_events").update(payload).eq("id",existing.id).select("id").single():await db.from("financial_notification_events").insert(payload).select("id").single();
 if(saved.error||!saved.data){console.error("Financial email audit failed",{invoiceId,event,code:saved.error?.code});return {ok:false};}
 if(!key||!from){console.error("Financial email delivery is not configured",{invoiceId,event,missing:[!key?"RESEND_API_KEY":null,!from?"EMAIL_FROM":null].filter(Boolean)});return {ok:false};}
 try{const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json",...(!options.forceResend?{"Idempotency-Key":`financial-email-${saved.data.id}`}:{})},body:JSON.stringify({from:receipt?`${(business?.name||"Servonas").replace(/[\r\n<>"\\]/g,"").trim()} <${from.match(/<([^>]+)>/)?.[1]??from}>`:from,to:[recipient],...(receipt&&business?.email?{reply_to:business.email}:{}),subject:`${labels[event]} — ${business?.name||"Servonas"} ${i.invoice_number}`,text:receipt?.text??lines.join("\n\n"),html:receipt?.html??`<div style="font-family:Arial,sans-serif;line-height:1.6">${lines.map(x=>`<p>${esc(x)}</p>`).join("")}</div>`})});const result=await response.json() as {id?:string;message?:string};if(!response.ok||!result.id)throw new Error(result.message||`Resend HTTP ${response.status}`);await db.from("financial_notification_events").update({status:"sent",provider_message_id:result.id,sent_at:new Date().toISOString(),error_message:null}).eq("id",saved.data.id);console.info("Financial email delivered",{invoiceId,event,recipient,messageId:result.id});return {ok:true};}catch(e){const message=e instanceof Error?e.message:"Email failed";await db.from("financial_notification_events").update({status:"failed",error_message:message.slice(0,1000)}).eq("id",saved.data.id);console.error("Financial email delivery failed",{invoiceId,event,message});return {ok:false};}
}
