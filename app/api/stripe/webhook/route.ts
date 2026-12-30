import {currentInvoiceIntentStatus} from "@/lib/financial/stripeInvoiceEventStatus";
import {reconcileAutomaticFailure} from "@/lib/financial/reconcileAutomaticFailure";
import {rentalReplayConflict,validRentalProviderAmounts,validRentalGross,rentalStripeFeeBreakdown,type RentalPaymentEvidence} from "@/lib/rentalPaymentEvidence";
import {verifiedRentalDeposit,rentalJobPaymentStatus} from "@/lib/rentalDepositFulfillment";
import {deliverPaidBookingCommunications} from "@/lib/communications/paidBookingCommunications";
import {processFeeIntentWebhook,isTerminalUnpaidCheckout} from "@/lib/pricing/feeIntentWebhook";
import {scheduleBookingPush} from "@/lib/bookingPush/schedule";
import { NextResponse } from "next/server";
import Stripe from "stripe";
import {ensureRentalBookingJob,RentalBookingJobPersistenceError} from "@/lib/rentalBookingJob";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { sendRentalLifecycleSms } from "@/lib/communications/rentalLifecycleSms";
import {processStripeAccountEvent} from "@/lib/stripeAccountWebhook";
import { sendInvoiceFinancialEmail } from "@/lib/communications/invoiceEmailService";
import {recordBookingFunnelEvent} from "@/lib/bookingFunnel";
import {createBusinessNotification} from "@/lib/businessNotifications";
import {fulfillPaidRentalBooking} from "@/lib/rentalPaymentFulfillment";
import {applyPaidBookingItemAmendment} from "@/lib/bookingManage/stagedAmendments";
import {closeVerifiedCheckoutClaim} from "@/lib/bookingManage/closeVerifiedCheckoutClaim";
import {fulfillCustomerBalanceCheckoutPayment} from "@/lib/financial/customerBalancePaymentFulfillment";
import {sendSmartUpsellBusinessNotification} from "@/lib/communications/smartUpsellEmailService";
import {releaseReservedPlatformFee,queuePlatformFeeReconciliation} from "@/lib/pricing/feeLifecycle";
import {refundCapturedPlatformFee} from "@/lib/pricing/applicationFeeRefunds";

export const runtime = "nodejs";

type AdminClient=NonNullable<ReturnType<typeof getSupabaseAdmin>>;
type DatabaseError={code?:string;message?:string;details?:string;hint?:string};

function sanitizedDatabaseError(error:DatabaseError|null|undefined){
 return error?{code:error.code??null,message:error.message??null,details:error.details??null,hint:error.hint??null}:null;
}

class PaidRentalWebhookError extends Error{
 constructor(
  message:string,
  readonly operation:string,
  readonly resource:string,
  readonly downstreamStatus:number|null=null,
  readonly downstreamResponse:ReturnType<typeof sanitizedDatabaseError>=null,
 ){super(message);this.name="PaidRentalWebhookError";}
}

function requireDatabaseSuccess(error:DatabaseError|null|undefined,operation:string,resource:string){
 if(error)throw new PaidRentalWebhookError(`${operation} failed (${error.code??"unknown"}).`,operation,resource,400,sanitizedDatabaseError(error));
}

async function payloadHash(rawBody:string){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(rawBody));
  return Buffer.from(digest).toString("hex");
}

async function reconcilePlatformFeeRefundEvent(event:Stripe.Event,stripe:Stripe,supabase:AdminClient){
 const charge=event.data.object as Stripe.Charge;
 const accountId=typeof event.account==="string"?event.account:null;
 if(!accountId||!charge.id)return;
 const {data:reservation,error}=await supabase.from("platform_fee_reservations").select("id,business_id,provider_charge_id").eq("provider_charge_id",charge.id).maybeSingle();
 if(error||!reservation)return;
 const refunds=(charge.refunds?.data??[]).filter(refund=>refund.status==="succeeded");
 for(const refund of refunds){
  try{await refundCapturedPlatformFee(supabase,stripe,{reservationId:reservation.id,businessId:reservation.business_id,providerRefundId:refund.id,customerRefundCents:refund.amount,eventId:`${event.id}:${refund.id}`,connectedAccountId:accountId});}
  catch(error){console.error("Platform fee refund requires reconciliation",{eventId:event.id,reservationId:reservation.id,message:error instanceof Error?error.message:"unknown"});}
 }
}

async function recordPlatformFeeDispute(event:Stripe.Event,supabase:AdminClient){
 const dispute=event.data.object as Stripe.Dispute;
 const accountId=typeof event.account==="string"?event.account:null;
 if(!accountId||!dispute.id||typeof dispute.charge!=="string")return;
 const {data:reservation,error}=await supabase.from("platform_fee_reservations").select("id,business_id").eq("provider_charge_id",dispute.charge).maybeSingle();
 if(error||!reservation)return;
 const finalOutcome=dispute.status==="won"||dispute.status==="lost"?dispute.status:null;
 const {error:upsertError}=await supabase.from("platform_fee_disputes").upsert({business_id:reservation.business_id,reservation_id:reservation.id,provider_dispute_id:dispute.id,status:dispute.status,final_outcome:finalOutcome,metadata:{charge_id:dispute.charge,amount:dispute.amount,event_id:event.id,connected_account_id:accountId},updated_at:new Date().toISOString()},{onConflict:"provider_dispute_id"});
 if(upsertError)throw new Error(`Dispute persistence failed (${upsertError.code}).`);
 // Stripe does not guarantee an application-fee reversal from dispute status alone.
 // Queue final outcomes for reconciliation instead of creating a financial adjustment.
 if(finalOutcome)await queuePlatformFeeReconciliation(supabase,{businessId:reservation.business_id,reservationId:reservation.id,connectedAccountId:accountId,type:"dispute_final",error:`Dispute ${dispute.id} closed ${finalOutcome}; verify application-fee financial objects.`});
}

function invoicePaymentReference(event:Stripe.Event){
  const object=event.data.object;
  if("metadata" in object&&["invoice_payment","rental_completion_autopay","recurring_visit_autopay"].includes(object.metadata?.servonas_kind??"")){
    return object.metadata?.payment_id??("client_reference_id" in object?object.client_reference_id:null);
  }
  return null;
}

async function processInvoicePaymentEvent(
  event:Stripe.Event,
  rawBody:string,
  stripe:Stripe,
  supabase:AdminClient,
){
  const paymentId=invoicePaymentReference(event);
  if(!paymentId)return null;
  const accountId=typeof event.account==="string"?event.account:null;
  if(!accountId){
    console.error("Invoice payment webhook missing connected account",{eventId:event.id,eventType:event.type,paymentId});
    return NextResponse.json({error:"Connected account is required."},{status:400});
  }
  const {data:claims,error:claimError}=await supabase.rpc("claim_invoice_webhook_event",{
    p_event:event.id,p_account:accountId,p_type:event.type,p_hash:await payloadHash(rawBody),p_payment:paymentId,
  });
  const claim=claims?.[0];
  if(claimError||!claim)return NextResponse.json({error:"Webhook claim unavailable."},{status:500});
  if(claim.disposition==="done")return NextResponse.json({received:true,duplicate:true});
  if(claim.disposition!=="claimed")return NextResponse.json({error:"Webhook processing in progress."},{status:503});
  const ledgerId=claim.event_id,claimToken=claim.claim_token;
  try{
    const {data:payment,error:lookupError}=await supabase.from("payments")
      .select("id,business_id,invoice_id,job_id,provider_account_id,status,amount_cents,currency")
      .eq("id",paymentId).eq("provider","stripe").eq("provider_account_id",accountId).maybeSingle();
    if(lookupError)throw new Error(`Payment lookup failed (${lookupError.code}).`);
    if(!payment){
      await supabase.from("payment_webhook_events").update({
        processing_status:"ignored",processed_at:new Date().toISOString(),safe_metadata:{payment_id:paymentId,reason:"payment_not_found_for_account"},
      }).eq("id",ledgerId).eq("processing_token",claimToken);
      console.warn("Invoice payment webhook ignored",{eventId:event.id,eventType:event.type,paymentId,accountId,reason:"payment_not_found_for_account"});
      return NextResponse.json({received:true,ignored:true});
    }
    let status:"requires_action"|"processing"|"succeeded"|"failed"|"canceled";
    let intent:Stripe.PaymentIntent|null=null;
    if(event.type.startsWith("checkout.session.")){
      const eventSession=event.data.object as Stripe.Checkout.Session;
      const session=await stripe.checkout.sessions.retrieve(eventSession.id,{expand:["payment_intent.latest_charge"]},{stripeAccount:accountId});
      intent=typeof session.payment_intent==="object"?session.payment_intent:null;
      status=session.payment_status==="paid"?"succeeded":
        session.status==="expired"&&(!intent||intent.status==="canceled")?"canceled":"processing";
    }else{
      const eventIntent=event.data.object as Stripe.PaymentIntent;
      intent=await stripe.paymentIntents.retrieve(eventIntent.id,{expand:["latest_charge"]},{stripeAccount:accountId});
      // The retrieved intent is authoritative even for an older failure event.
      status=currentInvoiceIntentStatus(intent);
    }
    const automatic=intent&&["rental_completion_autopay","recurring_visit_autopay"].includes(intent.metadata?.servonas_kind??"");
    if(automatic&&intent&&(intent.metadata.business_id!==payment.business_id||
      intent.metadata.payment_id!==payment.id||intent.amount!==Number(payment.amount_cents)||
      intent.currency.toUpperCase()!==String(payment.currency).toUpperCase()))
      throw new Error("Automatic payment evidence mismatch.");
    if(automatic&&intent&&intent.status!=="succeeded"){
      const recovered=await reconcileAutomaticFailure(supabase,{stripe,businessId:payment.business_id,
        accountId,paymentId:payment.id,intentId:intent.id,amountCents:Number(payment.amount_cents),
        currency:intent.currency,occurredAt:event.type==="payment_intent.payment_failed"?new Date(event.created*1000).toISOString():null,eventId:event.id});
      if(recovered){
        const {error:finishError}=await supabase.from("payment_webhook_events").update({
          processing_status:"processed",processed_at:new Date().toISOString(),last_error:null,
        }).eq("id",ledgerId).eq("processing_token",claimToken);
        if(finishError)throw finishError;
        return NextResponse.json({received:true});
      }
      // Nonterminal automatic outcomes retain their protection.
      if(status==="canceled")throw new Error("Canceled intent requires reconciliation");
    }
    const charge=intent&&typeof intent.latest_charge==="object"?intent.latest_charge as Stripe.Charge:null;
    const paymentMethod=intent?.payment_method_types?.[0]??null;
    const occurredAt=new Date(event.created*1000).toISOString();
    const {data:reconciled,error:reconcileError}=await supabase.rpc("reconcile_invoice_online_payment",{
      p_business_id:payment.business_id,p_payment_id:payment.id,p_status:status,
      p_payment_intent_id:intent?.id??null,p_charge_id:charge?.id??null,
      p_payment_method_type:paymentMethod,p_receipt_url:charge?.receipt_url??null,
      p_failure_code:intent?.last_payment_error?.code??null,p_failure_message:intent?.last_payment_error?.message??null,
      p_occurred_at:occurredAt,
    });
    if(reconcileError)throw new Error(`Payment reconciliation failed (${reconcileError.code}).`);
    const {error:operationError}=await supabase.rpc("resolve_completed_job_payment_operation",{
      p_payment_id:payment.id,p_payment_intent_id:intent?.id??null,p_status:status,
      p_evidence:{source:"stripe_webhook",provider_event_id:event.id,status},
    });
    if(operationError)throw operationError;
    const invoiceId=reconciled?.[0]?.invoice_id;
    if(invoiceId){
      const notification=status==="succeeded"?"receipt_sent":
        !automatic&&event.type==="payment_intent.payment_failed"&&intent?.status==="requires_payment_method"?"payment_failed":null;
      if(notification)await sendInvoiceFinancialEmail(invoiceId,notification,{paymentId:payment.id});
    }
    await supabase.from("payment_webhook_events").update({
      processing_status:"processed",processed_at:new Date().toISOString(),
      safe_metadata:{payment_id:payment.id,business_id:payment.business_id,invoice_id:payment.invoice_id,status},
    }).eq("id",ledgerId).eq("processing_token",claimToken);
    if(status==="succeeded")await sendRentalLifecycleSms({jobId:payment.job_id??undefined,paymentId:payment.id,type:"payment_receipt",authoritativeBalanceDueCents:Number(reconciled?.[0]?.balance_due_cents??0),authoritativePaymentAmountCents:Number(payment.amount_cents??0)}).catch(()=>console.error("Rental payment receipt SMS failed",{businessId:payment.business_id,paymentId:payment.id}));
    return NextResponse.json({received:true});
  }catch(error){
    const message=error instanceof Error?error.message:"Unknown invoice payment webhook error.";
    await supabase.from("payment_webhook_events").update({processing_status:"failed",last_error:message.slice(0,1000)}).eq("id",ledgerId).eq("processing_token",claimToken);
    console.error("Invoice payment webhook processing failed",{eventId:event.id,eventType:event.type,paymentId,accountId,message});
    return NextResponse.json({error:"Invoice payment processing failed."},{status:500});
  }
}

async function processInvoiceRefundEvent(event:Stripe.Event,rawBody:string,supabase:AdminClient){
  const refund=event.data.object as Stripe.Refund;
  if(refund.metadata?.servonas_kind!=="invoice_refund"||!refund.metadata.refund_id)return null;
  const refundId=refund.metadata.refund_id;
  const accountId=typeof event.account==="string"?event.account:null;
  if(!accountId)return NextResponse.json({error:"Connected account is required."},{status:400});
  let ledger=await supabase.from("payment_webhook_events").insert({
    provider:"stripe",provider_event_id:event.id,provider_account_id:accountId,event_type:event.type,
    processing_status:"processing",attempt_count:1,payload_hash:await payloadHash(rawBody),safe_metadata:{refund_id:refundId},
  }).select("id").single();
  if(ledger.error?.code==="23505"){
    const retry=await supabase.from("payment_webhook_events").update({
      processing_status:"processing",last_error:null,
    }).eq("provider","stripe").eq("provider_event_id",event.id).eq("processing_status","failed").select("id").maybeSingle();
    if(retry.error)return NextResponse.json({error:"Webhook retry unavailable."},{status:500});
    if(!retry.data)return NextResponse.json({received:true,duplicate:true});
    ledger=retry as typeof ledger;
  }
  if(ledger.error||!ledger.data){
    console.error("Invoice refund webhook ledger failed",{eventId:event.id,eventType:event.type,code:ledger.error?.code});
    return NextResponse.json({error:"Webhook ledger unavailable."},{status:500});
  }
  try{
    const {data:refundRecord,error:refundError}=await supabase.from("payment_refunds")
      .select("id,business_id,payment_id,amount_cents").eq("id",refundId).maybeSingle();
    if(refundError)throw new Error(`Refund lookup failed (${refundError.code}).`);
    const {data:payment,error:paymentError}=refundRecord?await supabase.from("payments")
      .select("id,provider_account_id,provider_payment_intent_id,invoice_id").eq("id",refundRecord.payment_id).eq("business_id",refundRecord.business_id).maybeSingle():{data:null,error:null};
    if(paymentError)throw new Error(`Refund payment lookup failed (${paymentError.code}).`);
    if(!refundRecord||payment?.provider_account_id!==accountId){
      await supabase.from("payment_webhook_events").update({
        processing_status:"ignored",processed_at:new Date().toISOString(),safe_metadata:{refund_id:refundId,reason:"refund_not_found_for_account"},
      }).eq("id",ledger.data.id);
      return NextResponse.json({received:true,ignored:true});
    }
    const status=refund.status==="succeeded"?"succeeded":refund.status==="failed"?"failed":
      refund.status==="canceled"?"canceled":refund.status==="requires_action"?"requires_action":"pending";
    const {data:review,error:reviewError}=await supabase.from("refund_review_requests")
      .select("id").eq("business_id",refundRecord.business_id).eq("refund_id",refundRecord.id).maybeSingle();
    if(reviewError)throw new Error("Refund review lookup failed.");
    if(review){
      const intent=typeof refund.payment_intent==="string"?refund.payment_intent:refund.payment_intent?.id;
      if(intent!==payment.provider_payment_intent_id||refund.amount!==Number(refundRecord.amount_cents))
        throw new Error("Refund payment identity or amount mismatch.");
    }
    const {error:reconcileError}=review
      ?await supabase.rpc("reconcile_reviewed_booking_refund",{
        p_business:refundRecord.business_id,p_refund:refundRecord.id,p_account:accountId,
        p_provider_refund:refund.id,p_status:status,p_failure:refund.failure_reason??null,
      })
      :await supabase.rpc("reconcile_invoice_refund",{
        p_business_id:refundRecord.business_id,p_refund_id:refundRecord.id,p_status:status,
        p_provider_refund_id:refund.id,p_failure_message:refund.failure_reason??null,
        p_completed_at:status==="succeeded"?new Date(event.created*1000).toISOString():null,
      });
    if(reconcileError)throw new Error(`Refund reconciliation failed (${reconcileError.code}).`);
    if(status==="succeeded"&&payment?.invoice_id)await sendInvoiceFinancialEmail(payment.invoice_id,"refund_issued",{paymentId:payment.id,refundId:refundRecord.id});
    await supabase.from("payment_webhook_events").update({
      processing_status:"processed",processed_at:new Date().toISOString(),
      safe_metadata:{refund_id:refundId,business_id:refundRecord.business_id,payment_id:refundRecord.payment_id,status},
    }).eq("id",ledger.data.id);
    return NextResponse.json({received:true});
  }catch(error){
    const message=error instanceof Error?error.message:"Unknown invoice refund webhook error.";
    await supabase.from("payment_webhook_events").update({processing_status:"failed",last_error:message.slice(0,1000)}).eq("id",ledger.data.id);
    console.error("Invoice refund webhook processing failed",{eventId:event.id,eventType:event.type,refundId,accountId,message});
    return NextResponse.json({error:"Invoice refund processing failed."},{status:500});
  }
}

async function beginPaidRentalEvent(event:Stripe.Event,rawBody:string,supabase:AdminClient,bookingId:string,businessId:string|null){
 const accountId=typeof event.account==="string"?event.account:null;
 const {data,error}=await supabase.rpc("claim_paid_rental_event",{
  p_event:event.id,p_account:accountId,p_type:event.type,p_hash:await payloadHash(rawBody),p_booking:bookingId
 });
 const claim=data?.[0];
 if(error||!claim)throw new PaidRentalWebhookError("Paid rental claim unavailable.","webhook_claim","payment_webhook_events");
 return {id:claim.event_id as string,token:(claim.claim_token??"") as string,
  duplicate:claim.disposition==="done",busy:claim.disposition!=="claimed"&&claim.disposition!=="done"};
}

async function recordPaidRentalFailure(input:{
 supabase:AdminClient;ledgerId:string|null;ledgerToken:string|null;event:Stripe.Event;bookingId:string;businessId:string|null;businessSlug:string|null;
 checkoutSessionId:string;paymentIntentId:string|null;customerId:string|null;jobId:string|null;error:unknown;
}){
 const failure=input.error instanceof PaidRentalWebhookError?input.error:input.error instanceof RentalBookingJobPersistenceError
  ?new PaidRentalWebhookError(input.error.message,input.error.operation,input.error.resource,400,sanitizedDatabaseError(input.error.databaseError))
  :new PaidRentalWebhookError(input.error instanceof Error?input.error.message:"Unknown paid rental fulfillment failure.","rental_fulfillment","bookings/jobs");
 const recovery={
  businessId:input.businessId,businessSlug:input.businessSlug,stripeEventId:input.event.id,stripeEventType:input.event.type,
  checkoutSessionId:input.checkoutSessionId,paymentIntentId:input.paymentIntentId,bookingId:input.bookingId,
  customerId:input.customerId,jobId:input.jobId,failingOperation:failure.operation,downstreamResource:failure.resource,
  downstreamStatus:failure.downstreamStatus,downstreamResponse:failure.downstreamResponse,message:failure.message,retryState:"retryable",
 };
 if(input.ledgerId&&input.ledgerToken)await input.supabase.from("payment_webhook_events").update({
  processing_status:"failed",last_error:failure.message.slice(0,1000),safe_metadata:{workflow:"rental_booking",...recovery},
 }).eq("id",input.ledgerId).eq("processing_token",input.ledgerToken);
 console.error("PAID BOOKING FAILED TO CREATE JOB",recovery);
 if(input.businessId){
  try{
   const {data:booking}=await input.supabase.from("bookings")
    .select("booking_number,deposit_cents,rental_starts_at,job_id,customers(first_name,last_name)")
    .eq("id",input.bookingId).eq("business_id",input.businessId).maybeSingle();
   const customer=booking?.customers as unknown as {first_name?:string;last_name?:string}|null;
   const name=[customer?.first_name,customer?.last_name].filter(Boolean).join(" ")||"Customer";
   const reference=booking?.booking_number? `#${booking.booking_number}` : input.bookingId;
   const amount=typeof booking?.deposit_cents==="number"?` $ ${(booking.deposit_cents/100).toFixed(2)}`.replace("$ ","$"):"";
   const date=booking?.rental_starts_at?new Intl.DateTimeFormat("en-US",{timeZone:"America/Phoenix",dateStyle:"medium"}).format(new Date(booking.rental_starts_at)):"";
   const feeFailure=failure.message.includes("fee breakdown");
   await createBusinessNotification({
   businessId:input.businessId,type:"paid_booking_recovery_required",category:"payments",
   title:feeFailure?"Deposit fee reconciliation required":"Paid booking requires review",
   body:`${name}, booking ${reference}${amount}${date?" · "+date:""}${booking?.job_id?" · Job "+booking.job_id:""}. Stripe payment needs review at ${failure.operation}. Do not collect the deposit again.`,
   priority:"urgent",actionLabel:"Review booking",actionUrl:input.businessSlug?`/app/${encodeURIComponent(input.businessSlug)}/bookings?booking=${encodeURIComponent(input.bookingId)}`:null,
   externalResourceId:input.bookingId,dedupeKey:`paid-booking-job-failure:${input.bookingId}`,
   metadata:{stripeEventId:input.event.id,checkoutSessionId:input.checkoutSessionId,paymentIntentId:input.paymentIntentId,bookingId:input.bookingId,customerId:input.customerId,jobId:booking?.job_id??input.jobId,failingOperation:failure.operation,retryState:"retryable"},
   });
   // Refresh legacy alerts in place so their original deduplication key survives.
   await input.supabase.from("business_notifications").update({type:"paid_booking_recovery_required",
    title:feeFailure?"Deposit fee reconciliation required":"Paid booking requires review",
    body:`${name}, booking ${reference}${amount}${date?" · "+date:""}. Review ${failure.operation}. Do not collect the deposit again.`,
    updated_at:new Date().toISOString()}).eq("business_id",input.businessId)
    .eq("dedupe_key",`paid-booking-job-failure:${input.bookingId}`).neq("status","resolved");
  }catch(notificationError){console.error("Paid booking failure notification could not be saved",{businessId:input.businessId,bookingId:input.bookingId,message:notificationError instanceof Error?notificationError.message:"unknown"});}
 }
}

export async function POST(request: Request) {
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const connectWebhookSecret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  const supabase = getSupabaseAdmin();
  if (!stripeKey || (!webhookSecret && !connectWebhookSecret) || !supabase) {
    return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });

  const stripe = new Stripe(stripeKey);
  let event: Stripe.Event|null=null;
  const rawBody = await request.text();
  let signatureError:unknown;
  for(const secret of [...new Set([connectWebhookSecret,webhookSecret].filter(Boolean) as string[])]){
    try{event=stripe.webhooks.constructEvent(rawBody,signature,secret);break;}
    catch(error){signatureError=error;}
  }
  if(!event){
    console.error("Invalid Stripe webhook signature:", signatureError);
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
  }

  // Fee lifecycle is independent of booking fulfillment. It is driven only by a
  // verified Connect webhook and the actual application-fee object on the charge.
  if(["payment_intent.succeeded","payment_intent.payment_failed","payment_intent.canceled"].includes(event.type)){
    const intent=event.data.object as Stripe.PaymentIntent;
    const reservationId=intent.metadata?.servonas_fee_reservation_id,accountId=typeof event.account==="string"?event.account:null;
    if(reservationId&&accountId){
      try{
        await processFeeIntentWebhook(supabase,stripe,event);
      }catch(error){const message=error instanceof Error?error.message:"unknown";const businessId=intent.metadata?.business_id;if(businessId)await queuePlatformFeeReconciliation(supabase,{businessId,reservationId,connectedAccountId:accountId,paymentIntentId:intent.id,type:"missing_application_fee",error:message}).catch(()=>undefined);console.error("Platform fee lifecycle requires reconciliation",{eventId:event.id,reservationId,message});return NextResponse.json({error:"Platform fee reconciliation required."},{status:500});}
    }
  }
  if(event.type==="checkout.session.expired"){
    const expired=event.data.object as Stripe.Checkout.Session,reservationId=expired.metadata?.servonas_fee_reservation_id,accountId=typeof event.account==="string"?event.account:null,businessId=expired.metadata?.business_id;
    if(reservationId&&accountId&&businessId){try{const session=await stripe.checkout.sessions.retrieve(expired.id,{expand:["payment_intent"]},{stripeAccount:accountId});const intent=typeof session.payment_intent==="object"?session.payment_intent:null;if(!isTerminalUnpaidCheckout(session))await queuePlatformFeeReconciliation(supabase,{businessId,reservationId,connectedAccountId:accountId,paymentIntentId:intent?.id??null,checkoutSessionId:session.id,type:"checkout_expiration_uncertain",error:"Expired event did not prove terminal payment state."});else await releaseReservedPlatformFee(supabase,{reservationId,eventId:event.id,reason:"checkout.session.expired"});}catch(error){await queuePlatformFeeReconciliation(supabase,{businessId,reservationId,connectedAccountId:accountId,checkoutSessionId:expired.id,type:"checkout_expiration_uncertain",error:error instanceof Error?error.message:"unknown"}).catch(()=>undefined);}}
  }
  if(event.type==="charge.refunded"){
    try{await reconcilePlatformFeeRefundEvent(event,stripe,supabase);}catch(error){console.error("Platform fee refund webhook failed",{eventId:event.id,message:error instanceof Error?error.message:"unknown"});return NextResponse.json({error:"Platform fee refund reconciliation required."},{status:500});}
  }
  if(["charge.dispute.created","charge.dispute.updated","charge.dispute.closed"].includes(event.type)){
    try{await recordPlatformFeeDispute(event,supabase);}catch(error){console.error("Platform fee dispute webhook failed",{eventId:event.id,message:error instanceof Error?error.message:"unknown"});return NextResponse.json({error:"Platform fee dispute reconciliation required."},{status:500});}
  }

  if(event.type==="account.updated"){
    const account=event.data.object as Stripe.Account;
    const status=await processStripeAccountEvent(supabase,stripe,event.id,account.id,await payloadHash(rawBody));
    return NextResponse.json({received:status===200},{status});
  }

  if([
    "checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed","checkout.session.expired",
    "payment_intent.processing","payment_intent.requires_action","payment_intent.payment_failed","payment_intent.succeeded","payment_intent.canceled",
  ].includes(event.type)){
    const response=await processInvoicePaymentEvent(event,rawBody,stripe,supabase);
    if(response)return response;
  }

  if(["refund.created","refund.updated","refund.failed"].includes(event.type)){
    const response=await processInvoiceRefundEvent(event,rawBody,supabase);
    if(response)return response;
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const eventSession = event.data.object as Stripe.Checkout.Session;
    const bookingId = eventSession.metadata?.booking_id;
    if(eventSession.metadata?.payment_kind==="smart_upsell_revision"&&bookingId&&eventSession.payment_status==="paid"){
      const businessId=eventSession.metadata.business_id,amendmentId=eventSession.metadata.amendment_id;
      const accountId=typeof event.account==="string"?event.account:null;
      if(!businessId||!amendmentId||!accountId)return NextResponse.json({error:"Checkout identity incomplete."},{status:400});
      const ledger=await beginPaidRentalEvent(event,rawBody,supabase,bookingId,businessId);
      if(ledger.duplicate)return NextResponse.json({received:true,duplicate:true});
      if(ledger.busy)return NextResponse.json({error:"Webhook requires review or is processing."},{status:503});
      try{
        const session=await stripe.checkout.sessions.retrieve(eventSession.id,{
          expand:["payment_intent.latest_charge.balance_transaction","payment_intent.payment_method"]
        },{stripeAccount:accountId});
        const intent=typeof session.payment_intent==="object"?session.payment_intent:null;
        const charge=intent&&typeof intent.latest_charge==="object"?intent.latest_charge:null;
        const balance=charge&&typeof charge.balance_transaction==="object"?charge.balance_transaction:null;
        const method=intent&&typeof intent.payment_method==="object"?intent.payment_method:null;
        const fees=balance?rentalStripeFeeBreakdown({amount:balance.amount,fee:balance.fee,net:balance.net,
          applicationFee:charge?.application_fee_amount??0,currency:balance.currency,details:balance.fee_details??null}):null;
        const amount=Number(session.amount_total??0);
        if(!intent||!charge||!balance||!fees||!method||intent.status!=="succeeded"||session.payment_status!=="paid"||
          session.id!==eventSession.id||session.metadata?.business_id!==businessId||session.metadata?.booking_id!==bookingId||
          session.metadata?.amendment_id!==amendmentId||session.metadata?.offer_id!==eventSession.metadata.offer_id||
          !validRentalProviderAmounts({amount,intentAmount:intent.amount_received,chargeAmount:charge.amount_captured,
            balanceAmount:balance.amount,balanceNet:fees.net,processingFee:fees.processing,platformFee:fees.platform,
            currency:session.currency??"",intentCurrency:intent.currency,chargeCurrency:charge.currency,balanceCurrency:balance.currency,
            chargePaid:charge.paid&&charge.status==="succeeded",
            chargeSourceMatches:(typeof balance.source==="string"?balance.source:balance.source?.id)===charge.id}))
          throw new Error("Smart Upsell payment evidence requires reconciliation.");
        const {data:finalized,error}=await supabase.rpc("finalize_smart_upsell_revision",{p_business:businessId,p_amendment:amendmentId,
          p_evidence:{accountId,sessionId:session.id,intentId:intent.id,chargeId:charge.id,amountCents:amount,currency:"USD",
            processingFeeCents:fees.processing,platformFeeCents:fees.platform,netAmountCents:fees.net,method:method.type,
            occurredAt:new Date(event.created*1000).toISOString()}});
        if(error)throw new Error("Smart Upsell amendment requires reconciliation.");
        if(!finalized?.idempotent&&session.metadata?.offer_id){
          const notification=await sendSmartUpsellBusinessNotification({businessId,bookingId,
            offerId:session.metadata.offer_id,amendmentId,amountPaidCents:amount});
          if(!notification.ok)console.error("Smart Upsell business email requires review",{businessId,bookingId,amendmentId});
        }
        const {error:finishError,data:finishData}=await supabase.from("payment_webhook_events").update({processing_status:"processed",
          processed_at:new Date().toISOString(),last_error:null,safe_metadata:{workflow:"smart_upsell_revision",
            booking_id:bookingId,business_id:businessId,amendment_id:amendmentId}}).eq("id",ledger.id).eq("processing_token",ledger.token).select("id").maybeSingle();
        if(finishError||!finishData)throw new Error("Webhook completion requires reconciliation.");
        return NextResponse.json({received:true});
      }catch{
        await supabase.from("payment_webhook_events").update({processing_status:"failed",
          last_error:"Smart Upsell payment requires reconciliation.",safe_metadata:{workflow:"smart_upsell_revision",
            booking_id:bookingId,business_id:businessId,amendment_id:amendmentId,recoverable:true}}).eq("id",ledger.id).eq("processing_token",ledger.token);
        return NextResponse.json({error:"Paid amendment requires reconciliation."},{status:500});
      }
    }
    if(eventSession.metadata?.payment_kind==="booking_item_amendment"&&eventSession.metadata?.amendment_id&&bookingId&&eventSession.payment_status==="paid"){
      const businessId=eventSession.metadata.business_id??null;if(!businessId)return NextResponse.json({received:true});
      const ledger=await beginPaidRentalEvent(event,rawBody,supabase,bookingId,businessId);if(ledger.duplicate)return NextResponse.json({received:true,duplicate:true});
      if(ledger.busy)return NextResponse.json({error:"Webhook requires review or is processing."},{status:503});
      try{const session=await stripe.checkout.sessions.retrieve(eventSession.id,{},typeof event.account==="string"?{stripeAccount:event.account}:undefined);const paymentIntentId=typeof session.payment_intent==="string"?session.payment_intent:session.payment_intent?.id??null;const amendment=await applyPaidBookingItemAmendment(supabase,{amendmentId:eventSession.metadata.amendment_id,paymentReference:paymentIntentId,checkoutSessionId:session.id,amountPaidCents:Number(session.amount_total??0)});const completion=await supabase.from("payment_webhook_events").update({processing_status:"processed",processed_at:new Date().toISOString(),last_error:null,safe_metadata:{workflow:"booking_item_amendment",booking_id:bookingId,business_id:businessId,amendment_id:eventSession.metadata.amendment_id}}).eq("id",ledger.id).eq("processing_token",ledger.token).select("id").maybeSingle();if(completion.error||!completion.data)throw new Error("Webhook completion requires reconciliation.");if(amendment.applied&&amendment.smartUpsell){const notification=await sendSmartUpsellBusinessNotification({...amendment.smartUpsell,amountPaidCents:Number(session.amount_total??0)});if(!notification.ok)console.error("Smart Upsell business notification email was not delivered",{bookingId,businessId,offerId:amendment.smartUpsell.offerId,error:notification.error});}return NextResponse.json({received:true});}catch(error){const message=error instanceof Error?error.message:"booking amendment application failed";await supabase.from("payment_webhook_events").update({processing_status:"failed",last_error:message.slice(0,1000),safe_metadata:{workflow:"booking_item_amendment",booking_id:bookingId,business_id:businessId,amendment_id:eventSession.metadata.amendment_id,recoverable:true}}).eq("id",ledger.id).eq("processing_token",ledger.token);console.error("PAID BOOKING AMENDMENT APPLICATION FAILED",{bookingId,businessId,amendmentId:eventSession.metadata.amendment_id,message});return NextResponse.json({error:"Paid amendment requires reconciliation.",code:"booking_amendment_application_failed"},{status:500});}
    }
    if (bookingId && eventSession.payment_status === "paid" && eventSession.metadata?.payment_kind==="customer_balance") {
      const businessId=eventSession.metadata?.business_id??null;if(!businessId)return NextResponse.json({received:true});
      const accountId=typeof event.account==="string"?event.account:null;
      if(!accountId)return NextResponse.json({error:"Connected account required."},{status:400});
      const reference=`checkout:${eventSession.id}:${bookingId}`;
      const {data:claims,error:claimError}=await supabase.rpc("claim_invoice_webhook_event",{
        p_event:event.id,p_account:accountId,p_type:event.type,p_hash:await payloadHash(rawBody),p_payment:reference
      });
      const lease=claims?.[0];
      if(claimError||!lease)return NextResponse.json({error:"Webhook claim unavailable."},{status:500});
      if(lease.disposition==="done")return NextResponse.json({received:true,duplicate:true});
      if(lease.disposition!=="claimed")return NextResponse.json({error:"Webhook processing in progress."},{status:503});
      try{
       const session=await stripe.checkout.sessions.retrieve(eventSession.id,{expand:["payment_intent.latest_charge"]},{stripeAccount:accountId});
       const intent=typeof session.payment_intent==="object"?session.payment_intent:null;
       if(!intent||intent.status!=="succeeded")throw new Error("Stripe payment was not successful.");
       const [{data:account,error:accountError},{data:claim,error:lookupError}]=await Promise.all([
        supabase.from("business_payment_accounts").select("business_id").eq("business_id",businessId).eq("provider","stripe").eq("provider_account_id",accountId).maybeSingle(),
        supabase.from("p0_booking_checkout_claims").select("amount_cents,status").eq("business_id",businessId).eq("booking_id",bookingId).eq("session_id",session.id).in("status",["active","paid"]).maybeSingle()
       ]);
       if(accountError||lookupError||!account||!claim||session.metadata?.business_id!==businessId||
        session.metadata?.booking_id!==bookingId||intent.amount_received!==Number(claim.amount_cents)||
        session.amount_total!==Number(claim.amount_cents)||intent.currency!=="usd")
        throw new Error("Customer balance account or checkout claim mismatch.");
       const result=await fulfillCustomerBalanceCheckoutPayment(supabase,{businessId,bookingId,connectedAccountId:accountId,session,intent,source:"webhook"});
       const {error:closeError}=await supabase.from("p0_booking_checkout_claims").update({status:"paid",updated_at:new Date().toISOString()}).eq("business_id",businessId).eq("booking_id",bookingId).eq("session_id",session.id).eq("status","active");
       if(closeError)throw closeError;
       const {error:finishError}=await supabase.from("payment_webhook_events").update({processing_status:"processed",processed_at:new Date().toISOString(),last_error:null,
        safe_metadata:{workflow:"customer_balance",claim_reference:reference,booking_id:bookingId,business_id:businessId,checkout_session_id:session.id,payment_intent_id:intent.id,payment_id:result.paymentId,invoice_id:result.invoiceId}})
        .eq("id",lease.event_id).eq("processing_token",lease.claim_token);
       if(finishError)throw finishError;
       return NextResponse.json({received:true});
      }catch(error){
       await supabase.from("payment_webhook_events").update({processing_status:"failed",last_error:error instanceof Error?error.message.slice(0,1000):"customer balance payment failed"})
        .eq("id",lease.event_id).eq("processing_token",lease.claim_token);
       return NextResponse.json({error:"Customer payment requires reconciliation."},{status:500});
      }
    }
    if (bookingId && eventSession.payment_status === "paid") {
      let ledgerId:string|null=null,ledgerToken:string|null=null,jobId:string|null=null,customerId:string|null=null,businessId=eventSession.metadata?.business_id??null,businessSlug:string|null=null;
      let paymentIntentId=typeof eventSession.payment_intent==="string"?eventSession.payment_intent:eventSession.payment_intent?.id??null;
      try{
        const ledger=await beginPaidRentalEvent(event,rawBody,supabase,bookingId,businessId);
        ledgerId=ledger.id;ledgerToken=ledger.token;
        if(ledger.duplicate)return NextResponse.json({received:true,duplicate:true});
      if(ledger.busy)return NextResponse.json({error:"Webhook requires review or is processing."},{status:503});
        const session=await stripe.checkout.sessions.retrieve(eventSession.id,{
          expand:["discounts.promotion_code","discounts.coupon","payment_intent.payment_method","payment_intent.latest_charge.balance_transaction"],
        },typeof event.account==="string"?{stripeAccount:event.account}:undefined);
        paymentIntentId=typeof session.payment_intent==="string"?session.payment_intent:session.payment_intent?.id??null;
        const finalTotalCents=Number(session.metadata?.total_cents||0),amountPaidCents=Number(session.amount_total||0),discountCents=Number(session.metadata?.discount_cents||0);
        businessId=session.metadata?.business_id??businessId;
        if(businessId){const business=await supabase.from("businesses").select("slug").eq("id",businessId).maybeSingle();businessSlug=business.data?.slug??null;}
        const discount=session.discounts?.[0],promotionCode=discount&&typeof discount!=="string"&&discount.promotion_code,coupon=discount&&typeof discount!=="string"&&discount.coupon;
        const promotionCodeId=typeof promotionCode==="string"?promotionCode:promotionCode&&typeof promotionCode==="object"?promotionCode.id:null;
        const couponId=typeof coupon==="string"?coupon:coupon&&typeof coupon==="object"?coupon.id:null;
        const intent=typeof session.payment_intent==="object"?session.payment_intent:null;
        const paymentMethod=intent&&typeof intent.payment_method==="object"?intent.payment_method as Stripe.PaymentMethod:null;
        const providerCustomerId=typeof session.customer==="string"?session.customer:session.customer?.id??null;
        if(!intent?.id||intent.status!=="succeeded"||session.payment_status!=="paid"||!businessId)throw new PaidRentalWebhookError("Stripe payment identity is incomplete.","persist_payment_ledger","payments",422,null);
        const charge=typeof intent.latest_charge==="object"?intent.latest_charge as Stripe.Charge:null;
        const balanceTransaction=charge&&typeof charge.balance_transaction==='object'?charge.balance_transaction as Stripe.BalanceTransaction:null;
        let processingFeeCents:number|null=Number(balanceTransaction?.fee??0),platformFeeCents:number|null=Number(charge?.application_fee_amount??0),netAmountCents:number|null=amountPaidCents-processingFeeCents-platformFeeCents;
        const depositRequest=session.metadata?.payment_kind==="rental_deposit_request";
        let verifiedDeposit: {deposit_cents:number;amount_paid_cents:number;discount_cents:number;cumulativePaid:number}|null=null;
        let repairedWithoutResend=false;

        if(depositRequest){
          const fees=balanceTransaction?rentalStripeFeeBreakdown({amount:balanceTransaction.amount,fee:balanceTransaction.fee,
            net:balanceTransaction.net,applicationFee:platformFeeCents!,currency:balanceTransaction.currency,details:balanceTransaction.fee_details??null}):null;
          // A verified gross payment remains visible while fee evidence is pending.
          processingFeeCents=fees?.processing??null;platformFeeCents=fees?.platform??null;netAmountCents=fees?.net??null;
          const accountId=typeof event.account==="string"?event.account:null;
          const [bookingRead,accountRead,attemptRead,paymentRead]=await Promise.all([
            supabase.from("bookings").select("business_id,customer_id,job_id,status,total_cents,deposit_cents,amount_paid_cents,discount_cents,stripe_checkout_session_id,agreement_accepted_at,payment_reconciliation_status").eq("id",bookingId).eq("business_id",businessId).maybeSingle(),
            supabase.from("business_payment_accounts").select("provider_account_id").eq("business_id",businessId).eq("provider","stripe").maybeSingle(),
            supabase.from("rental_deposit_checkout_attempts").select("amount_cents,account_id").eq("business_id",businessId).eq("booking_id",bookingId).eq("session_id",session.id).is("retired_at",null).maybeSingle(),
            supabase.from("payments").select("id,business_id,booking_id,customer_id,job_id,invoice_id,provider_account_id,provider_payment_intent_id,provider_checkout_session_id,provider_charge_id,amount_cents,status,currency,payment_purpose,idempotency_key,payment_method_type,processing_fee_cents,platform_fee_cents,net_amount_cents,fee_reconciliation_status").eq("business_id",businessId).eq("provider","stripe").eq("provider_account_id",accountId??"").eq("provider_payment_intent_id",intent.id).maybeSingle(),
          ]);
          for(const read of [bookingRead,accountRead,attemptRead,paymentRead])requireDatabaseSuccess(read.error,"verify_deposit_payment","bookings");
          const b=bookingRead.data,a=attemptRead.data,p=paymentRead.data;
          const chargeIntent=typeof charge?.payment_intent==="string"?charge.payment_intent:charge?.payment_intent?.id;
          const balanceSource=balanceTransaction?(typeof balanceTransaction.source==="string"?balanceTransaction.source:balanceTransaction.source?.id):null;
          if(!b||!accountId||!charge?.id||!paymentMethod?.type||
            session.id!==eventSession.id||session.metadata?.booking_id!==bookingId||session.metadata?.business_id!==businessId||
            !validRentalGross({amount:amountPaidCents,intentAmount:Number(intent.amount_received),chargeAmount:Number(charge.amount_captured),
              currency:session.currency??"",intentCurrency:intent.currency,chargeCurrency:charge.currency,
              chargePaid:charge.paid&&charge.status==="succeeded",chargeIntentMatches:chargeIntent===intent.id,
              refundedAmount:charge.amount_refunded,refunded:charge.refunded})||
            (balanceTransaction&&(balanceSource!==charge.id||balanceTransaction.amount!==amountPaidCents||
              balanceTransaction.currency.toLowerCase()!==session.currency?.toLowerCase())))
            throw new PaidRentalWebhookError("Stripe deposit evidence is incomplete or inconsistent.","verify_deposit_payment","payments",503,null);
          const evidence:RentalPaymentEvidence={businessId,bookingId,customerId:b.customer_id,jobId:b.job_id,accountId,
            intentId:intent.id,sessionId:session.id,chargeId:charge.id,amount:amountPaidCents,currency:session.currency!,
            method:paymentMethod.type,processingFee:processingFeeCents,platformFee:platformFeeCents,net:netAmountCents};
          // Compare identity before updating any pending fee record.
          const comparison=p&&p.fee_reconciliation_status==="pending"
            ? {...evidence,processingFee:null,platformFee:null,net:null}
            : p&&processingFeeCents===null
              ? {...evidence,processingFee:p.processing_fee_cents,platformFee:p.platform_fee_cents,net:p.net_amount_cents}
              : evidence;
          const conflict=p?rentalReplayConflict(p,comparison):null;
          if(conflict)throw new PaidRentalWebhookError(`Stripe deposit ${conflict} conflict requires reconciliation.`,"verify_deposit_payment","payments",409,null);
          if(p&&p.fee_reconciliation_status==="pending"&&fees){
            const reconciled=await supabase.rpc("reconcile_rental_deposit_fees",{p_business:businessId,p_payment:p.id,
              p_account:accountId,p_intent:intent.id,p_charge:charge.id,p_amount:amountPaidCents,
              p_processing:fees.processing,p_platform:fees.platform,p_net:fees.net});
            requireDatabaseSuccess(reconciled.error,"reconcile_deposit_fees","payments");
          } else if(p&&p.fee_reconciliation_status==="reconciled"&&processingFeeCents===null){
            processingFeeCents=p.processing_fee_cents;platformFeeCents=p.platform_fee_cents;netAmountCents=p.net_amount_cents;
          }
          if(p){
            const repair=await supabase.from("billing_audit_events").select("id").eq("business_id",businessId)
              .eq("payment_id",p.id).eq("event_type","rental_booking_reconciled").maybeSingle();
            requireDatabaseSuccess(repair.error,"verify_repair_notification_policy","billing_audit_events");
            repairedWithoutResend=!!repair.data;
          }
          const matches=!!p;
          if(matches&&b.job_id&&Number(b.amount_paid_cents??0)<Number(b.deposit_cents))
            throw new PaidRentalWebhookError("The deposit payment requires reconciliation.","verify_deposit_payment","bookings",409,null);
          let cumulativePaid:number;
          try{cumulativePaid=verifiedRentalDeposit({booking:{status:b.status,total:Number(b.total_cents),deposit:Number(b.deposit_cents),paid:Number(b.amount_paid_cents??0),sessionId:b.stripe_checkout_session_id,agreementAccepted:!!b.agreement_accepted_at,reconciliationClear:b.payment_reconciliation_status==="clear"},
            session:{id:session.id,total:finalTotalCents,amount:amountPaidCents,currency:session.currency,accountMatches:accountRead.data?.provider_account_id===accountId},
            attempt:a?{amount:Number(a.amount_cents),accountMatches:a.account_id===accountId}:null,ledgerMatches:matches});}
          catch{throw new PaidRentalWebhookError("The deposit payment requires reconciliation.","verify_deposit_payment","bookings",409,null);}
          verifiedDeposit={deposit_cents:Number(b.deposit_cents),amount_paid_cents:Number(b.amount_paid_cents??0),discount_cents:Number(b.discount_cents??0),cumulativePaid};

        }
        const ledgerPayment=await supabase.rpc("record_rental_stripe_payment",{
          p_business_id:businessId,p_booking_id:bookingId,p_customer_id:customerId,p_job_id:jobId,p_invoice_id:null,
          p_connected_account_id:typeof event.account==="string"?event.account:null,p_payment_intent_id:intent.id,
          p_checkout_session_id:session.id,p_charge_id:charge?.id??null,p_amount_cents:amountPaidCents,
          p_processing_fee_cents:processingFeeCents,p_platform_fee_cents:platformFeeCents,p_net_amount_cents:netAmountCents,
          p_currency:session.currency,p_payment_method_type:paymentMethod?.type??"card",p_occurred_at:new Date(event.created*1000).toISOString(),
          p_payment_purpose:"deposit",p_idempotency_key:`rental:${typeof event.account==="string"?event.account:"unknown"}:${intent.id}`,
        });
        requireDatabaseSuccess(ledgerPayment.error,"persist_payment_ledger","payments");
        jobId=await fulfillPaidRentalBooking({
          confirmBooking:async()=>{
            const acceptedDeposit=verifiedDeposit;
            const cumulativePaid=acceptedDeposit?acceptedDeposit.cumulativePaid:amountPaidCents;
            const result=await supabase.rpc("confirm_legacy_rental_booking",{
              p_business:businessId,p_booking:bookingId,p_patch:{
              stripe_checkout_session_id:session.id,stripe_payment_intent_id:paymentIntentId,
              deposit_cents:acceptedDeposit?acceptedDeposit.deposit_cents:amountPaidCents,amount_paid_cents:cumulativePaid,
              balance_due_cents:Math.max(0,finalTotalCents-cumulativePaid),paid_at:new Date().toISOString(),
              ...(depositRequest?{}:{discount_cents:discountCents,discount_id:session.metadata?.discount_id||null,
               discount_code:session.metadata?.discount_code||null,discount_name:session.metadata?.discount_name||null,
               stripe_promotion_code_id:promotionCodeId,stripe_coupon_id:couponId}),
              }
            });
            if(!result.error&&!repairedWithoutResend)scheduleBookingPush();
            const confirmed={error:result.error,data:(Array.isArray(result.data)?result.data[0]:result.data) as {business_id:string;customer_id:string|null;job_id:string|null}|null};
            requireDatabaseSuccess(confirmed.error,"confirm_paid_booking","bookings");
            if(!confirmed.data)throw new PaidRentalWebhookError("The paid booking record was not found.","confirm_paid_booking","bookings",404,null);
            if(businessId&&confirmed.data.business_id!==businessId)throw new PaidRentalWebhookError("The paid booking tenant does not match Stripe metadata.","verify_booking_tenant","bookings",409,null);
            businessId=confirmed.data.business_id??businessId;customerId=confirmed.data.customer_id??null;jobId=confirmed.data.job_id??null;
          },
          confirmItems:async()=>{const result=await supabase.from("booking_items").update({status:"confirmed"}).eq("booking_id",bookingId);requireDatabaseSuccess(result.error,"confirm_booking_items","booking_items");},
          ensureJob:async()=>{
            const id=await ensureRentalBookingJob(supabase,bookingId);
            const read=await supabase.from("bookings").select("status,total_cents,amount_paid_cents,balance_due_cents").eq("id",bookingId).eq("business_id",businessId).maybeSingle();
            requireDatabaseSuccess(read.error,"sync_job_payment_read","bookings");
            const b=read.data;
            if(!b||!["confirmed","paid","completed"].includes(b.status))throw new PaidRentalWebhookError("Booking confirmation is incomplete.","sync_job_payment","bookings",409,null);
            const status=rentalJobPaymentStatus(Number(b.total_cents),Number(b.amount_paid_cents??0),Number(b.balance_due_cents??0));
            if(!status)throw new PaidRentalWebhookError("Booking balance requires reconciliation.","sync_job_payment","bookings",409,null);
            const update=await supabase.from("jobs").update({payment_status:status}).eq("id",id).eq("business_id",businessId).neq("payment_status",status);
            requireDatabaseSuccess(update.error,"sync_job_payment","jobs");
            return id;
          },
          saveFinalPaymentAuthorization:async()=>{
            if(session.metadata?.final_payment_authorized!=="true")return;
            if(!providerCustomerId||!paymentMethod?.id)throw new PaidRentalWebhookError("Stripe did not return the authorized customer payment method.","save_final_payment_authorization","bookings",422,null);
            const result=await supabase.from("bookings").update({final_payment_authorized_at:new Date(event.created*1000).toISOString(),final_payment_authorization_version:session.metadata?.final_payment_authorization_version??"checkout_v1",final_payment_authorization_source:"customer_checkout",stripe_customer_id:providerCustomerId,stripe_payment_method_id:paymentMethod.id}).eq("id",bookingId);
            requireDatabaseSuccess(result.error,"save_final_payment_authorization","bookings");
          },
        });
        if(businessId){const redemption=await supabase.rpc("finalize_discount_redemption",{p_business_id:businessId,p_booking_id:bookingId});requireDatabaseSuccess(redemption.error,"finalize_discount_redemption","rpc/finalize_discount_redemption");}
        // Deposit requests also create checkout claims. Close the matching claim
        // only after the verified payment and booking have been fulfilled.
        const closed=await closeVerifiedCheckoutClaim(supabase,businessId,bookingId,session.id);
        requireDatabaseSuccess(closed.error,"close_checkout_claim","p0_booking_checkout_claims");
        const processed=await supabase.from("payment_webhook_events").update({processing_status:"processed",processed_at:new Date().toISOString(),last_error:null,safe_metadata:{workflow:"rental_booking",business_id:businessId,business_slug:businessSlug,booking_id:bookingId,job_id:jobId,checkout_session_id:session.id,payment_intent_id:paymentIntentId,payment_status:"succeeded"}}).eq("id",ledgerId).eq("processing_token",ledgerToken??"").select("id").maybeSingle();
        requireDatabaseSuccess(processed.error,"webhook_ledger_complete","payment_webhook_events");if(!processed.data)throw new Error("Webhook completion requires reconciliation.");
        if(businessId&&(!depositRequest||processingFeeCents!==null))await supabase.from("business_notifications").update({status:"resolved",resolved_at:new Date().toISOString(),updated_at:new Date().toISOString(),metadata:{bookingId,jobId,retryState:"recovered"}}).eq("business_id",businessId).eq("dedupe_key",`paid-booking-job-failure:${bookingId}`);
        if(businessId)await Promise.allSettled([
          recordBookingFunnelEvent(supabase,{businessId,sessionId:session.metadata?.attribution_session_id,event:"booking_completed",eventKey:`${bookingId}:booking_completed`,bookingId,inventoryItemId:session.metadata?.inventory_item_ids?.split(",")[0]??null,metadata:{payment_mode:"stripe",item_count:Number(session.metadata?.item_count??0)},bookingTotalCents:finalTotalCents,amountPaidCents,currency:String(session.currency??"usd").toUpperCase()}),
          recordBookingFunnelEvent(supabase,{businessId,sessionId:session.metadata?.attribution_session_id,event:"payment_completed",eventKey:`${bookingId}:payment_completed`,bookingId,inventoryItemId:session.metadata?.inventory_item_ids?.split(",")[0]??null,metadata:{payment_mode:"stripe",item_count:Number(session.metadata?.item_count??0)},bookingTotalCents:finalTotalCents,amountPaidCents,currency:String(session.currency??"usd").toUpperCase()}),
          recordBookingFunnelEvent(supabase,{businessId,sessionId:session.metadata?.attribution_session_id,event:"payment_succeeded",eventKey:`${bookingId}:payment_succeeded`,bookingId,inventoryItemId:session.metadata?.inventory_item_ids?.split(",")[0]??null,metadata:{payment_mode:"stripe"},bookingTotalCents:finalTotalCents,amountPaidCents,currency:String(session.currency??"usd").toUpperCase()}),
          recordBookingFunnelEvent(supabase,{businessId,sessionId:session.metadata?.attribution_session_id,event:"booking_confirmed",eventKey:`${bookingId}:booking_confirmed`,bookingId,inventoryItemId:session.metadata?.inventory_item_ids?.split(",")[0]??null,metadata:{payment_mode:"stripe"},bookingTotalCents:finalTotalCents,amountPaidCents,currency:String(session.currency??"usd").toUpperCase()}),
        ]);
        if(businessId&&depositRequest&&processingFeeCents===null){
          await createBusinessNotification({businessId,type:"paid_booking_recovery_required",category:"payments",
            title:"Deposit recorded, fees awaiting reconciliation",
            body:`Booking ${bookingId}: the verified deposit was recorded. Stripe fee evidence is pending. Do not collect the deposit again.`,
            priority:"urgent",actionLabel:"Review booking",actionUrl:businessSlug?`/app/${encodeURIComponent(businessSlug)}/bookings?booking=${encodeURIComponent(bookingId)}`:null,
            externalResourceId:bookingId,dedupeKey:`paid-booking-job-failure:${bookingId}`,
            metadata:{bookingId,jobId,failingOperation:"reconcile_deposit_fees",retryState:"pending_fees"}});
        }
        if(businessId&&!repairedWithoutResend)await deliverPaidBookingCommunications({businessId,bookingId,jobId,businessSlug});
        // Receipt URL enrichment is independent of message delivery.
        try{
          if(paymentIntentId){const paymentIntent=await stripe.paymentIntents.retrieve(paymentIntentId,{expand:["latest_charge"]},typeof event.account==="string"?{stripeAccount:event.account}:undefined);const charge=typeof paymentIntent.latest_charge==="object"?paymentIntent.latest_charge as Stripe.Charge:null;if(charge?.receipt_url)await supabase.from("bookings").update({stripe_receipt_url:charge.receipt_url}).eq("id",bookingId);}
        }catch{console.error("Paid rental receipt URL lookup failed",{bookingId,businessId});}
      }catch(error){
        await recordPaidRentalFailure({supabase,ledgerId,ledgerToken,event,bookingId,businessId,businessSlug,checkoutSessionId:eventSession.id,paymentIntentId,customerId,jobId,error});
        return NextResponse.json({error:"Stripe confirmed payment, but Servonas could not finish the booking job. The event is safe to retry.",code:"paid_booking_fulfillment_failed"},{status:500});
      }
    }
  }

  if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
    const session = event.data.object as Stripe.Checkout.Session;
    if(session.metadata?.payment_kind==="booking_item_amendment"&&session.metadata?.amendment_id){
      await supabase.from("booking_amendments").update({status:event.type==="checkout.session.expired"?"expired":"failed",expired_at:event.type==="checkout.session.expired"?new Date().toISOString():null,failure_reason:event.type==="checkout.session.expired"?"checkout expired":"payment failed"}).eq("id",session.metadata.amendment_id).in("status",["pending_payment","payment_processing"]);
      return NextResponse.json({received:true});
    }
    const bookingId = session.metadata?.booking_id;
    if(bookingId&&session.metadata?.payment_kind==="customer_balance"&&event.type==="checkout.session.expired"&&typeof event.account==="string"){
      const verified=await stripe.checkout.sessions.retrieve(session.id,{expand:["payment_intent"]},{stripeAccount:event.account});
      const intent=typeof verified.payment_intent==="object"?verified.payment_intent:null;
      if(verified.status==="expired"&&(!verified.payment_intent||intent?.status==="canceled")){
        const {error}=await supabase.from("p0_booking_checkout_claims").update({status:"expired",updated_at:new Date().toISOString()})
          .eq("booking_id",bookingId).eq("business_id",session.metadata?.business_id??"").eq("session_id",session.id).eq("status","active");
        if(error)throw error;
      }
    }
    if (bookingId) {
      const depositRequest=session.metadata?.payment_kind==="rental_deposit_request";
      if(depositRequest)return NextResponse.json({received:true});
      await supabase.from("bookings").update({status:"expired"}).eq("id",bookingId).eq("status","pending_payment");
      await supabase.from("booking_items").update({status:"expired"}).eq("booking_id",bookingId).eq("status","pending_payment");
      if(session.metadata?.business_id)await supabase.from("discount_redemptions").update({status:"voided"}).eq("business_id",session.metadata.business_id).eq("booking_id",bookingId).eq("status","pending");
    }
  }

  if (event.type === "charge.refunded") {
    const charge = event.data.object as Stripe.Charge;
    const paymentIntentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
    if (paymentIntentId) {
      // Reviewed refunds are reconciled by refund events using the ledger.
      // The legacy charge handler must not overwrite booking totals or cancel items.
      const accountId=typeof event.account==="string"?event.account:null;
      if(accountId){
        const {data:payments,error:lookup}=await supabase.from("payments").select("id,business_id")
          .eq("provider_account_id",accountId).eq("provider_payment_intent_id",paymentIntentId);
        if(lookup)return NextResponse.json({error:"Refund identity lookup failed."},{status:500});
        for(const payment of payments??[]){
          const {data:review,error}=await supabase.from("refund_review_requests").select("id")
            .eq("business_id",payment.business_id).eq("payment_id",payment.id).limit(1).maybeSingle();
          if(error)return NextResponse.json({error:"Refund review lookup failed."},{status:500});
          if(review)return NextResponse.json({received:true,reviewed:true});
        }
      }
      const fullyRefunded = charge.refunded;
      const update: Record<string, unknown> = {
        refunded_cents: charge.amount_refunded,
        refunded_at: new Date().toISOString(),
      };
      if (fullyRefunded) update.status = "refunded";
      await supabase.from("bookings").update(update).eq("stripe_payment_intent_id", paymentIntentId);
      if (fullyRefunded) {
        const { data: booking } = await supabase.from("bookings").select("id").eq("stripe_payment_intent_id", paymentIntentId).single();
        if (booking?.id) await supabase.from("booking_items").update({ status: "refunded" }).eq("booking_id", booking.id);
      }
    }
  }

  return NextResponse.json({ received: true });
}
