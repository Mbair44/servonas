import {reconcileAutomaticFailure} from "./reconcileAutomaticFailure";
import {bookingPaymentNeedsReview} from "@/lib/bookingManage/paymentSafety";
import {isMixedBookingSnapshot,loadRentalBundlePresentation} from "@/lib/rentalBookingPresentation";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {generatePublicDocumentToken,publicDocumentTokenHash} from "@/lib/publicDocumentToken";
import {sendInvoiceFinancialEmail} from "@/lib/communications/invoiceEmailService";
import {stripeClient,stripeProviderError} from "@/lib/stripeConnect";
import {rentalCompletionBalance,authoritativeBookingBalance} from "@/lib/financial/rentalCompletionBalance";
import {sendRentalLifecycleSms} from "@/lib/communications/rentalLifecycleSms";
import {persistPaymentAllocation,associatePaymentAllocationIntent} from "@/lib/pricing/persistPaymentAllocation";
import {combinedEligibleAllocation} from "@/lib/pricing/paymentAllocation";
import {preparePlatformFee} from "@/lib/pricing/platformFeeEngine";
import {effectiveBookingObligation} from "@/lib/bookingManage/effectiveObligation";
import {authorizationEnabled} from "@/lib/bookingManage/paymentAuthorizationPolicy";

type CompletionResult={
  ok:boolean;
  invoiceId?:string;
  action?:"draft"|"sent"|"paid"|"payment_failed"|"scheduled"|"deferred"|"unauthorized";
  error?:string;
};

type CompletionBillingOptions={force?:boolean;forceAutoCharge?:boolean;completionCollection?:"charge"|"defer"};

export async function processCompletedJobBilling(jobId:string,options:CompletionBillingOptions={}):Promise<CompletionResult>{
 const db=getSupabaseAdmin();
 if(!db)return{ok:false,error:"Supabase is unavailable."};
 if(options.force)return runCompletedJobBilling(jobId,options);
 const {data:claim,error}=await db.rpc("claim_p0_completion_billing",{p_job:jobId,p_mode:options.completionCollection??"default"});
 if(error)return{ok:false,error:"completion_billing_claim_failed"};
 if(claim==="finished"){
  const {data:receipt}=await db.from("p0_completion_billing_receipts").select("outcome").eq("job_id",jobId).maybeSingle();
  const outcomes=["draft","sent","paid","scheduled","deferred"] as const;
  const action=outcomes.find(value=>value===receipt?.outcome);
  return action?{ok:true,action}:{ok:false,error:"completion_billing_requires_review"};
 }
 if(claim!=="claimed"&&claim!=="legacy")return{ok:false,error:"completion_billing_requires_review"};
 try{
  const result=await runCompletedJobBilling(jobId,options);
  if(claim==="claimed"){
   const {error:finishError}=await db.rpc("finish_p0_completion_billing",{
    p_job:jobId,p_outcome:result.error??result.action??"unknown",
    p_attention:!result.ok||result.action==="payment_failed"||result.action==="unauthorized",
   });
   if(finishError)return{ok:false,error:"completion_billing_receipt_failed"};
  }
  return result;
 }catch(error){
  if(claim==="claimed")await db.rpc("finish_p0_completion_billing",{p_job:jobId,p_outcome:"unexpected_error",p_attention:true});
  throw error;
 }
}

async function runCompletedJobBilling(jobId:string,options:CompletionBillingOptions):Promise<CompletionResult>{
 const db=getSupabaseAdmin();
 if(!db)return{ok:false,error:"Supabase is unavailable."};
 const {data:scheduledBooking,error:bookingLookupError}=await db.from("bookings").select("id,business_id,balance_charge_scheduled_for,final_payment_authorized_at,final_payment_authorization_version,balance_due_cents").eq("job_id",jobId).maybeSingle();
 if(bookingLookupError)return{ok:false,error:"booking_lookup_failed"};
 if(scheduledBooking&&isMixedBookingSnapshot(await loadRentalBundlePresentation(db,scheduledBooking.business_id,scheduledBooking.id))){
  if(options.forceAutoCharge)return {ok:false,error:"Mixed booking payments require review."};
  const result=await db.rpc("create_mixed_booking_invoice",{p_business:scheduledBooking.business_id,p_job:jobId});
  return result.error||!result.data?{ok:false,error:"Mixed booking invoicing requires review."}:{ok:true,invoiceId:String(result.data),action:"draft"};
 }
 // Renewed consent authorizes collection only at or after the displayed date,
 // even when staff completes the job or explicitly selects collection.
 if(scheduledBooking?.final_payment_authorization_version==="jira136_reauth_v1"&&
  !authorizationEnabled(scheduledBooking.business_id))return {ok:false,action:"unauthorized",error:"renewed_collection_disabled"};
 if(scheduledBooking?.final_payment_authorization_version==="jira136_reauth_v1"&&
  (!scheduledBooking.balance_charge_scheduled_for||new Date(scheduledBooking.balance_charge_scheduled_for).getTime()>Date.now()))
  return {ok:true,action:"scheduled"};
 if(options.completionCollection!=="charge"&&!options.force&&scheduledBooking?.final_payment_authorized_at&&Number(scheduledBooking.balance_due_cents)>0&&scheduledBooking.balance_charge_scheduled_for&&new Date(scheduledBooking.balance_charge_scheduled_for).getTime()>Date.now())return{ok:true,action:"scheduled"};
 const {data:created,error:createError}=await db.rpc("create_completed_job_invoice",{p_job_id:jobId});
 if(createError){
  console.error("Completed-job billing invoice creation failed",{jobId,code:createError.code,message:createError.message});
  return{ok:false,error:createError.code};
 }
 const result=Array.isArray(created)?created[0]:created;
 if(!result?.invoice_id)return{ok:false,error:"invoice_not_created"};
 const invoiceId=String(result.invoice_id);
 const {data:invoice,error:invoiceError}=await db.from("invoices")
  .select("id,business_id,customer_id,job_id,status,balance_due_cents,currency,billing_method_snapshot")
  .eq("id",invoiceId).maybeSingle();
 if(invoiceError||!invoice){
  console.error("Completed-job billing invoice lookup failed",{jobId,invoiceId,code:invoiceError?.code});
  return{ok:false,invoiceId,error:"invoice_lookup_failed"};
 }
 if(await bookingPaymentNeedsReview(db,invoice.business_id,jobId))return{ok:false,invoiceId,action:"payment_failed",error:"payment_operation_requires_reconciliation"};
 const {data:sourceJob}=await db.from("jobs").select("discount_snapshot").eq("id",jobId).eq("business_id",invoice.business_id).maybeSingle();
 if(sourceJob?.discount_snapshot){const {error:snapshotError}=await db.from("invoices").update({discount_snapshot:sourceJob.discount_snapshot}).eq("id",invoiceId).eq("status","draft");if(snapshotError)return {ok:false,invoiceId,error:"discount_snapshot_failed"};}
 const [{data:customerBilling},{data:businessBilling}]=await Promise.all([
  db.from("customer_billing_profiles").select("use_business_defaults,billing_method,auto_send_invoice")
   .eq("business_id",invoice.business_id).eq("customer_id",invoice.customer_id).maybeSingle(),
  db.from("business_billing_settings").select("default_billing_method,review_before_processing")
   .eq("business_id",invoice.business_id).maybeSingle(),
 ]);
 const useBusinessDefaults=!customerBilling||customerBilling.use_business_defaults;
 let billingMethod=useBusinessDefaults
  ?businessBilling?.default_billing_method??invoice.billing_method_snapshot??result.billing_method
  :customerBilling.billing_method??businessBilling?.default_billing_method??invoice.billing_method_snapshot??result.billing_method;
 let autoSend=useBusinessDefaults
  ?!Boolean(businessBilling?.review_before_processing)
  :customerBilling.auto_send_invoice??!Boolean(businessBilling?.review_before_processing);
 const {data:rentalBooking,error:rentalLookupError}=await db.from("bookings").select("id,discount_snapshot,subtotal_cents,tax_cents,total_cents,discount_cents,amount_paid_cents,refunded_cents,balance_due_cents,delivery_fee_cents,final_payment_authorized_at,stripe_customer_id,stripe_payment_method_id").eq("business_id",invoice.business_id).eq("job_id",jobId).maybeSingle();
 if(rentalLookupError)return{ok:false,invoiceId,error:"booking_lookup_failed"};
 let latestEffective:{collectableBalanceCents:number}|null=null;
 if(rentalBooking){
  const {error:lockError}=await db.rpc("lock_booking_financial_operations",{p_business_id:invoice.business_id,p_booking_id:rentalBooking.id});
  if(lockError)return{ok:true,invoiceId,action:"payment_failed",error:"financial_operation_locked"};
  const {data:effectiveAdjustments,error:adjustmentError}=await db.from("booking_amendment_financial_adjustments").select("adjustment_snapshot").eq("business_id",invoice.business_id).eq("booking_id",rentalBooking.id);
  if(adjustmentError)return{ok:false,invoiceId,error:"adjustment_lookup_failed"};
  const rentalBalance=effectiveBookingObligation({base:{subtotalCents:Number(rentalBooking.subtotal_cents??0),discountCents:Number(rentalBooking.discount_cents??0),taxCents:Number(rentalBooking.tax_cents??0),totalCents:Number(rentalBooking.total_cents??0),amountPaidCents:Number(rentalBooking.amount_paid_cents??0),refundedCents:Number(rentalBooking.refunded_cents??0)},adjustments:(effectiveAdjustments??[]).map((row:any)=>({status:"committed",...((row.adjustment_snapshot??{}) as Record<string,number>)}))});
  const {error:rentalInvoiceError}=await db.from("invoices").update({
   billing_method_snapshot:rentalBooking.final_payment_authorized_at&&rentalBooking.stripe_customer_id&&rentalBooking.stripe_payment_method_id?"auto_charge_after_completion":"invoice_after_completion",subtotal_cents:Number(rentalBooking.subtotal_cents??rentalBalance.subtotalCents),discount_total_cents:rentalBalance.discountCents,discount_snapshot:rentalBooking.discount_snapshot,
   tax_total_cents:Number(rentalBooking.tax_cents??0),fee_total_cents:Number(rentalBooking.delivery_fee_cents??0),grand_total_cents:rentalBalance.totalCents,deposit_type:rentalBalance.amountPaidCents>0?"fixed":"none",deposit_value:rentalBalance.amountPaidCents,deposit_required_cents:rentalBalance.amountPaidCents,
   amount_paid_cents:rentalBalance.amountPaidCents,balance_due_cents:rentalBalance.balanceDueCents,
  }).eq("id",invoiceId).eq("status","draft");
  if(rentalInvoiceError){
   console.error("Rental balance invoice preparation failed",{jobId,invoiceId,bookingId:rentalBooking.id,code:rentalInvoiceError.code});
   return{ok:false,invoiceId,error:rentalInvoiceError.code};
  }
  await db.from("invoice_fees").delete().eq("business_id",invoice.business_id).eq("invoice_id",invoiceId).eq("name_snapshot","Delivery");
  if(Number(rentalBooking.delivery_fee_cents)>0)await db.from("invoice_fees").insert({business_id:invoice.business_id,invoice_id:invoiceId,name_snapshot:"Delivery",amount_cents:Number(rentalBooking.delivery_fee_cents),sort_order:900});
  invoice.balance_due_cents=rentalBalance.balanceDueCents;
  const rentalAutopayAuthorized=Boolean(rentalBooking.final_payment_authorized_at&&rentalBooking.stripe_customer_id&&rentalBooking.stripe_payment_method_id);
  billingMethod=rentalAutopayAuthorized?"auto_charge_after_completion":"invoice_after_completion";
  autoSend=!rentalAutopayAuthorized;
  await db.from("invoice_events").insert({business_id:invoice.business_id,invoice_id:invoiceId,event_type:"updated",metadata:{automatic:true,source:"rental_job_completion",booking_id:rentalBooking.id,deposit_applied_cents:rentalBalance.amountPaidCents,remaining_balance_cents:rentalBalance.balanceDueCents}});
 }
 if(options.completionCollection==="charge"&&!rentalBooking&&Number(invoice.balance_due_cents)>0){
  const {data:authorization,error:authorizationError}=await db.from("customer_billing_profiles")
   .select("autopay_enabled,provider_customer_id,default_payment_method_id")
   .eq("business_id",invoice.business_id).eq("customer_id",invoice.customer_id).maybeSingle();
  if(authorizationError)return{ok:false,invoiceId,error:"authorization_lookup_failed"};
  if(!authorization?.autopay_enabled||!authorization.provider_customer_id||!authorization.default_payment_method_id)
   return{ok:true,invoiceId,action:"unauthorized",error:"customer_authorization_required"};
  billingMethod="auto_charge_after_completion";autoSend=false;
 }
 if(options.completionCollection==="charge"&&rentalBooking&&Number(invoice.balance_due_cents)>0&&billingMethod!=="auto_charge_after_completion")return{ok:true,invoiceId,action:"unauthorized",error:"customer_authorization_required"};
 if(options.forceAutoCharge){billingMethod="auto_charge_after_completion";autoSend=false;}
 if(invoice.billing_method_snapshot!==billingMethod){
  await db.from("invoices").update({billing_method_snapshot:billingMethod}).eq("id",invoiceId);
 }
 if(rentalBooking&&Number(invoice.balance_due_cents)<=0){
  const now=new Date().toISOString();
  await db.from("invoices").update({status:"paid",paid_at:now,balance_due_cents:0}).eq("id",invoiceId).eq("status","draft");
  await db.from("invoice_events").insert({business_id:invoice.business_id,invoice_id:invoiceId,event_type:"paid",metadata:{automatic:true,source:"rental_job_completion",deposit_covered_balance:true}});
  return{ok:true,invoiceId,action:"paid"};
 }
 if(options.completionCollection==="defer")return{ok:true,invoiceId,action:"deferred"};
 if(billingMethod==="manual_billing")return{ok:true,invoiceId,action:"draft"};

 if(billingMethod==="invoice_after_completion"){
  if(!autoSend){
   console.info("Automatic completed-job invoice email skipped for review",{jobId,invoiceId,businessId:invoice.business_id,customerId:invoice.customer_id});
   return{ok:true,invoiceId,action:"draft"};
  }
  const token=generatePublicDocumentToken(),hash=await publicDocumentTokenHash(token);
  const {error}=await db.from("invoices").update({
   status:"sent",sent_at:new Date().toISOString(),public_token_hash:hash,
   public_token_expires_at:new Date(Date.now()+365*86400000).toISOString(),public_token_revoked_at:null,
  }).eq("id",invoiceId).eq("status","draft");
  if(error){
   console.error("Automatic recurring invoice finalization failed",{jobId,invoiceId,code:error.code});
   return{ok:false,invoiceId,error:error.code};
  }
  await db.from("invoice_events").insert({business_id:invoice.business_id,invoice_id:invoiceId,event_type:"sent",metadata:{automatic:true,source:"job_completion"}});
  const origin=(process.env.NEXT_PUBLIC_SITE_URL||"http://localhost:3000").replace(/\/$/,"");
  const email=await sendInvoiceFinancialEmail(invoiceId,"invoice_sent",{publicUrl:`${origin}/invoice/${token}`});
  if(!email.ok||("skipped" in email&&email.skipped)){
   console.error("Automatic completed-job invoice email failed",{jobId,invoiceId,reason:"skipped" in email&&email.skipped?"recipient_missing":"delivery_failed"});
   return{ok:false,invoiceId,action:"sent",error:"invoice_email_failed"};
  }
  return{ok:true,invoiceId,action:"sent"};
 }
 if(billingMethod!=="auto_charge_after_completion"){
  console.error("Completed-job billing method is unsupported",{jobId,invoiceId,billingMethod});
  return{ok:false,invoiceId,action:"draft",error:"unsupported_billing_method"};
 }
 if(Number(invoice.balance_due_cents)<=0){
  const now=new Date().toISOString();
  const {error}=await db.from("invoices").update({
   status:"paid",paid_at:now,balance_due_cents:0,
  }).eq("id",invoiceId).in("status",["draft","ready"]);
  if(error){
   console.error("Zero-balance completed-job invoice finalization failed",{jobId,invoiceId,code:error.code});
   return{ok:false,invoiceId,error:error.code};
  }
  await db.from("invoice_events").insert({
   business_id:invoice.business_id,invoice_id:invoiceId,event_type:"paid",
   metadata:{automatic:true,source:"job_completion",zero_balance:true},
  });
  return{ok:true,invoiceId,action:"paid"};
 }
 if(rentalBooking){
  const {data:collectionSafe,error:collectionSafetyError}=await db.rpc("guard_automatic_rental_collection",{p_business_id:invoice.business_id,p_booking_id:rentalBooking.id,p_invoice_id:invoiceId});
  if(collectionSafetyError||collectionSafe===false){
   console.error("Automatic rental collection blocked pending payment reconciliation",{jobId,invoiceId,bookingId:rentalBooking.id,code:collectionSafetyError?.code});
   return{ok:true,invoiceId,action:"payment_failed",error:"payment_reconciliation_required"};
  }
 }

 // Re-read the booking immediately before any provider call. The booking is the
 // authoritative source of the amount that may be collected; invoice snapshots
 // can legitimately lag a payment recorded through another path.
 if(rentalBooking){
  const {data:latestAdjustments,error:latestAdjustmentError}=await db.from("booking_amendment_financial_adjustments").select("adjustment_snapshot").eq("business_id",invoice.business_id).eq("booking_id",rentalBooking.id);
  if(latestAdjustmentError)return{ok:false,invoiceId,error:"adjustment_lookup_failed"};
  latestEffective=effectiveBookingObligation({base:{subtotalCents:Number(rentalBooking.subtotal_cents??0),discountCents:Number(rentalBooking.discount_cents??0),taxCents:Number(rentalBooking.tax_cents??0),totalCents:Number(rentalBooking.total_cents??0),amountPaidCents:Number(rentalBooking.amount_paid_cents??0),refundedCents:Number(rentalBooking.refunded_cents??0)},adjustments:(latestAdjustments??[]).map((row:any)=>({status:"committed",...((row.adjustment_snapshot??{}) as Record<string,number>)}))});
  const currentBalance=latestEffective.collectableBalanceCents;
  if(currentBalance<=0){
   await db.from("bookings").update({balance_due_cents:0,balance_charge_scheduled_for:null}).eq("id",rentalBooking.id).eq("business_id",invoice.business_id);
   await db.from("invoices").update({status:"paid",paid_at:new Date().toISOString(),balance_due_cents:0}).eq("id",invoiceId).in("status",["draft","ready","sent","viewed","partially_paid","overdue"]);
   await db.from("payment_attempts").update({status:"canceled",completed_at:new Date().toISOString(),failure_code:"already_paid",failure_reason:"Booking already paid"}).eq("invoice_id",invoiceId).in("status",["pending","failed"]);
   await db.from("invoice_events").insert({business_id:invoice.business_id,invoice_id:invoiceId,event_type:"voided",metadata:{reason:"Already paid",booking_id:rentalBooking.id,current_balance_cents:0}});
   console.info("Scheduled payment skipped: booking already paid",{jobId,bookingId:rentalBooking.id,invoiceId,currentBalance:0});
   return{ok:true,invoiceId,action:"paid"};
  }
  if(currentBalance!==Number(invoice.balance_due_cents??0)){
   await db.from("invoices").update({balance_due_cents:currentBalance}).eq("id",invoiceId).in("status",["draft","ready"]);
   invoice.balance_due_cents=currentBalance;
  }
 }
 const [{data:profile},{data:account}]=await Promise.all([
  db.from("customer_billing_profiles").select("provider_customer_id,default_payment_method_id,autopay_enabled")
   .eq("business_id",invoice.business_id).eq("customer_id",invoice.customer_id).maybeSingle(),
  db.from("business_payment_accounts").select("provider_account_id,charges_enabled,onboarding_status")
   .eq("business_id",invoice.business_id).eq("provider","stripe").maybeSingle(),
 ]);
 const {data:method}=profile?.default_payment_method_id?await db.from("customer_payment_methods")
  .select("id,provider_payment_method_id").eq("business_id",invoice.business_id)
  .eq("id",profile.default_payment_method_id).eq("status","active").maybeSingle():{data:null};
 const autopayEnabled=rentalBooking?Boolean(rentalBooking.final_payment_authorized_at&&rentalBooking.stripe_customer_id&&rentalBooking.stripe_payment_method_id):Boolean(profile?.autopay_enabled);
 const providerCustomerId=rentalBooking?.stripe_customer_id??profile?.provider_customer_id??null;
 const providerPaymentMethodId=rentalBooking?.stripe_payment_method_id??method?.provider_payment_method_id??null;
 if(!autopayEnabled||!providerCustomerId||!providerPaymentMethodId||!account?.provider_account_id||!account.charges_enabled){
  const reason=!autopayEnabled?"autopay_not_enabled":!providerPaymentMethodId?"payment_method_missing":"stripe_account_unavailable";
  await db.from("billing_audit_events").insert({business_id:invoice.business_id,customer_id:invoice.customer_id,job_id:invoice.job_id,invoice_id:invoiceId,event_type:"automatic_payment_failed",metadata:{reason,office_attention_required:true}});
  if(autopayEnabled)await sendInvoiceFinancialEmail(invoiceId,"payment_failed");
  return{ok:true,invoiceId,action:!autopayEnabled?"unauthorized":"payment_failed"};
 }
 await db.from("invoices").update({status:"ready",auto_charge_attempted_at:new Date().toISOString()})
  .eq("id",invoiceId).in("status",["draft","ready"]);
 const collectibleAmount=latestEffective?.collectableBalanceCents??Number(invoice.balance_due_cents);
 const {data:operationRows,error:operationError}=await db.rpc("claim_completed_job_payment_operation",{
  p_business_id:invoice.business_id,p_job_id:jobId,p_invoice_id:invoiceId,p_provider_account_id:account.provider_account_id,
  p_obligation_key:"completion_balance_v1",p_customer_id:invoice.customer_id,p_payment_method_id:method?.id??null,
  p_amount_cents:collectibleAmount,p_currency:invoice.currency,
 });
 const operation=Array.isArray(operationRows)?operationRows[0]:operationRows;
 if(operationError||!operation){
  console.error("Completed-job payment operation claim failed",{jobId,invoiceId,code:operationError?.code});
  return{ok:false,invoiceId,error:operationError?.code??"payment_operation_failed"};
 }
 if(operation.status==="quarantined")return{ok:true,invoiceId,action:"payment_failed",error:"payment_operation_quarantined"};
 if(operation.status==="succeeded")return{ok:true,invoiceId,action:"paid"};
 if(["quarantined","processing","requires_action","provider_pending","failed","canceled"].includes(operation.status))return{ok:true,invoiceId,action:"payment_failed",error:"payment_operation_requires_reconciliation"};
 const payment={id:String(operation.payment_id)};
 const attempt={id:String(operation.payment_attempt_id)};
 const attemptKey=String(operation.stripe_idempotency_key);
 const {data:started,error:startError}=await db.from("completed_job_payment_operations")
  .update({status:"provider_pending",updated_at:new Date().toISOString()})
  .eq("id",operation.operation_id).eq("status","ready").select("id").maybeSingle();
 if(startError||!started)return{ok:true,invoiceId,action:"payment_failed",error:"payment_operation_requires_reconciliation"};
 let providerIntentId:string|null=null;
 try{
 const allocation=await persistPaymentAllocation(db,{businessId:invoice.business_id,paymentKey:`recurring:${attemptKey}`,sourceReference:`invoice:${invoiceId}`,allocation:combinedEligibleAllocation("recurring_off_session",collectibleAmount,invoice.currency)});
 const fee=await preparePlatformFee(db,{businessId:invoice.business_id,idempotencyKey:`recurring:${attemptKey}`,allocation:{eligibleAmountCents:collectibleAmount,excludedAmountCents:0,reason:"allocation_v1"},expiresAt:new Date(Date.now()+60*60_000).toISOString()});
  const intent=await stripeClient().paymentIntents.create({
   amount:collectibleAmount,currency:invoice.currency.toLowerCase(),
   customer:providerCustomerId,payment_method:providerPaymentMethodId,
   confirm:true,off_session:true,
   metadata:{servonas_kind:rentalBooking?"rental_completion_autopay":"recurring_visit_autopay",business_id:invoice.business_id,invoice_id:invoiceId,payment_id:payment.id,job_id:jobId,...(fee.applicationFeeCents?{servonas_fee_reservation_id:fee.reservationId!}:{})},...(fee.applicationFeeCents?{application_fee_amount:fee.applicationFeeCents}:{}),
  },{stripeAccount:account.provider_account_id,idempotencyKey:attemptKey});
  providerIntentId=intent.id;
  await associatePaymentAllocationIntent(db,{allocationId:allocation?.id??null,businessId:invoice.business_id,paymentIntentId:intent.id});
  if(intent.status==="requires_payment_method"||intent.status==="canceled"){
   const reconciled=await reconcileAutomaticFailure(db,{stripe:stripeClient(),businessId:invoice.business_id,
    accountId:account.provider_account_id,paymentId:payment.id,intentId:intent.id,
    amountCents:collectibleAmount,currency:invoice.currency,occurredAt:null});
   if(reconciled)return {ok:true,invoiceId,action:"payment_failed",error:"payment_declined"};
   throw new Error("Automatic payment outcome requires reconciliation");
  }
  const status=intent.status==="succeeded"?"succeeded":intent.status==="processing"?"processing":"requires_action";
  const {error:reconcileError}=await db.rpc("reconcile_invoice_online_payment",{
   p_business_id:invoice.business_id,p_payment_id:payment.id,p_status:status,
   p_payment_intent_id:intent.id,p_charge_id:null,p_payment_method_type:"card",p_receipt_url:null,
   p_failure_code:null,p_failure_message:null,p_occurred_at:new Date().toISOString(),
  });
  if(reconcileError)throw new Error("Payment ledger reconciliation failed.");
  if(attempt?.id)await db.from("payment_attempts").update({
   payment_id:payment.id,provider_payment_intent_id:intent.id,status:status==="succeeded"?"succeeded":"pending",
   completed_at:status==="succeeded"?new Date().toISOString():null,
  }).eq("id",attempt.id);
  const {error:resolveError}=await db.rpc("resolve_completed_job_payment_operation",{p_payment_id:payment.id,p_payment_intent_id:intent.id,p_status:status,p_evidence:{source:"application_response",status}});
  if(resolveError)throw new Error("Payment operation reconciliation failed.");
  if(status==="succeeded"){
   await sendInvoiceFinancialEmail(invoiceId,"receipt_sent",{paymentId:payment.id}).catch(()=>console.error("Payment receipt email failed",{invoiceId}));
   await sendRentalLifecycleSms({ jobId, paymentId: payment.id, type: "payment_receipt" }).catch(() => console.error("Rental payment receipt SMS failed", { businessId: invoice.business_id, jobId, paymentId: payment.id }));
   return{ok:true,invoiceId,action:"paid"};
  }
  return{ok:true,invoiceId,action:"payment_failed"};
 }catch(error){
  const detail=stripeProviderError(error);
  // A Stripe error may carry the intent even when create() throws. Retrieve
  // it in the owning account before retiring it or releasing any blocker.
  const raw=error as {payment_intent?:{id?:string}|string;raw?:{payment_intent?:{id?:string}|string}};
  const ref=raw?.payment_intent??raw?.raw?.payment_intent;
  const candidate=providerIntentId??(typeof ref==="string"?ref:ref?.id);
  if(candidate){
   try{
    const reconciled=await reconcileAutomaticFailure(db,{stripe:stripeClient(),businessId:invoice.business_id,
     accountId:account.provider_account_id,paymentId:payment.id,intentId:candidate,
     amountCents:collectibleAmount,currency:invoice.currency,occurredAt:null});
    if(reconciled)return {ok:true,invoiceId,action:"payment_failed",error:"payment_declined"};
   }catch{/* Preserve quarantine if provider evidence or the transaction is unavailable. */}
  }
  // A timeout or process failure is not evidence that Stripe declined the card.
  // Keep the same payment identity and require verified provider reconciliation.
  if(providerIntentId){
   await db.from("completed_job_payment_operations").update({
    status:"quarantined",provider_payment_intent_id:providerIntentId,
    quarantine_reason:"provider_response_requires_reconciliation",updated_at:new Date().toISOString(),
   }).eq("id",operation.operation_id).in("status",["ready","provider_pending"]);
  }else await db.rpc("quarantine_completed_job_payment_operation",{p_payment_id:payment.id,p_reason:detail.code??"ambiguous_provider_outcome"});
  await db.from("billing_audit_events").insert({business_id:invoice.business_id,customer_id:invoice.customer_id,job_id:invoice.job_id,invoice_id:invoiceId,payment_id:payment.id,event_type:"automatic_payment_quarantined",metadata:{reason:detail.code??"ambiguous_provider_outcome",office_attention_required:true}});
  console.error("Automatic recurring payment quarantined",{jobId,invoiceId,paymentId:payment.id,code:detail.code});
  return{ok:true,invoiceId,action:"payment_failed",error:"payment_operation_quarantined"};
 }
}
