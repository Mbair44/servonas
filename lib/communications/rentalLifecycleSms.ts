import {snapshotReminder,type ElectricalSnapshot} from "@/lib/electricalRequirements";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { sendTenantTwilioMessage } from "@/lib/twilio/messageUsage";
import {claimGoogleReviewRequestEligibility} from "@/lib/googleReviewEligibility";
import {authoritativeBookingBalance} from "@/lib/financial/rentalCompletionBalance";
import {powerReminder} from "@/lib/rentalPower";
import {isRentalLifecycleSmsSuppressed, type RentalLifecycleSmsType} from "@/lib/communications/rentalLifecycleSmsPreferences";

type LifecycleType = RentalLifecycleSmsType;
type First<T> = T | T[] | null;
const first = <T,>(value: First<T>) => Array.isArray(value) ? value[0] ?? null : value;
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
const date = (value: string | null | undefined) => value ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`)) : "your rental date";

export function rentalLifecycleSmsBody(type: LifecycleType, businessName: string, rentalItemNames: string[], rentalDate: string | null, payment?: { amountCents: number; balanceDueCents: number; reviewUrl?: string; receiptUrl?: string },power?:{outlets:number|null;unconfigured:boolean;selection:string|null;generatorConfirmed:boolean;snapshot?:ElectricalSnapshot|null}) {
 const items = new Intl.ListFormat("en-US", { style: "long", type: "conjunction" }).format(rentalItemNames) || "rental";
 const prefix = `${businessName}: `;
 if (type === "reminder") {const reminder=power?.snapshot?snapshotReminder(power.snapshot):power&&!(power.selection==="generator_request"&&power.generatorConfirmed)?powerReminder({totalOutlets:Number(power.outlets??0),hasUnconfiguredItems:power.unconfigured},power.selection):"";return `${prefix}🎉 Just a reminder that your ${items} rental is coming up on ${date(rentalDate)}.${reminder?` ${reminder}`:""} We’re excited to be part of your event! Questions? Just reply here. Reply STOP to opt out.`;}
 if (type === "technician_en_route") return `${prefix}🚚 We’re on the way with your ${items}! We’ll see you soon. Questions? Just reply here. Reply STOP to opt out.`;
 if (type === "pickup_en_route") return `${prefix}🚚 We’re on the way to pick up your ${items}. We’ll see you soon. Questions? Just reply here. Reply STOP to opt out.`;
 if (type === "review_request") return `${prefix}Thanks for choosing us! 🎉 We hope you had a great experience with your ${items}. We’d love your feedback: ${payment?.reviewUrl} Reply STOP to opt out.`;
 return `${prefix}Payment received! We received your ${money(payment?.amountCents ?? 0)} payment for your ${items} rental.${payment?.balanceDueCents ? ` Remaining balance: ${money(payment.balanceDueCents)}.` : " Your rental is paid in full."}${payment?.receiptUrl ? ` View your receipt and full charges: ${payment.receiptUrl}` : ""} Thanks! Reply STOP to opt out.`;
}

export async function sendRentalLifecycleSms(input: { type: LifecycleType; bookingId?: string; jobId?: string; paymentId?: string; paymentReference?: string; forceResend?: boolean; authoritativeBalanceDueCents?: number; authoritativePaymentAmountCents?: number }) {
 const db = getSupabaseAdmin();
 if (!db) return { ok: false, error: "Supabase is unavailable." };
 let jobId = input.jobId, payment: { id: string; amount_cents: number; invoice_id: string | null } | null = null;
 if (input.paymentId) {
  const { data, error } = await db.from("payments").select("id,job_id,amount_cents,invoice_id,status").eq("id", input.paymentId).eq("status", "succeeded").maybeSingle();
  if (error || !data) return { ok: true, skipped: true, reason: "payment_not_succeeded" };
  payment = data; jobId = jobId ?? data.job_id;
 }
 let bookingQuery = db.from("bookings").select("id,business_id,customer_id,job_id,status,sms_consent,booking_number,total_cents,amount_paid_cents,balance_due_cents,receipt_token,power_outlets_required,power_requirements_unconfigured,power_selection,generator_coverage_confirmed,electrical_snapshot,customers(phone_normalized,sms_consent_status),businesses!bookings_business_id_fkey(name),booking_items(rental_date,inventory_items(name))");
 bookingQuery = input.bookingId ? bookingQuery.eq("id", input.bookingId) : bookingQuery.eq("job_id", jobId ?? "");
 const { data: booking, error: bookingError } = await bookingQuery.maybeSingle();
 if (bookingError || !booking || !booking.job_id || !["paid", "confirmed", "completed"].includes(booking.status)) return { ok: true, skipped: true, reason: "rental_booking_not_confirmed" };
 if (!booking.sms_consent) return { ok: true, skipped: true, reason: "sms_consent_not_granted" };
 if (input.type === "reminder" || input.type === "technician_en_route" || input.type === "pickup_en_route") {
  const {data:job,error:jobError}=await db.from("jobs").select("suppress_rental_reminder_sms,suppress_technician_en_route_sms").eq("id",booking.job_id).eq("business_id",booking.business_id).maybeSingle();
  if (jobError || !job) return { ok: false, error: "Job SMS preferences could not be loaded." };
  if (input.type !== "pickup_en_route" && isRentalLifecycleSmsSuppressed(input.type,job)) return { ok: true, skipped: true, reason: "job_sms_suppressed" };
 }
 const customer = first(booking.customers), business = first(booking.businesses);
 if (!customer?.phone_normalized || customer.sms_consent_status !== "express") return { ok: true, skipped: true, reason: "sms_consent_not_current" };
 const { data: phoneConsent, error: consentError } = await db.from("customer_sms_consents").select("status").eq("business_id", booking.business_id).eq("phone_e164", customer.phone_normalized).maybeSingle();
 if (consentError || phoneConsent?.status !== "express") return { ok: true, skipped: true, reason: "sms_consent_not_current" };
 // Booking totals and its payment ledger are authoritative for a rental
 // receipt. Do not use a potentially stale linked invoice balance here.
 const balanceDueCents = input.type === "payment_receipt" ? input.authoritativeBalanceDueCents == null ? authoritativeBookingBalance(booking.total_cents,booking.amount_paid_cents,booking.balance_due_cents) : Math.max(0,Math.round(Number(input.authoritativeBalanceDueCents)||0)) : 0;
 let reviewUrl: string | undefined;
 if (input.type === "review_request") {
  const { data: website } = await db.from("business_website_settings").select("google_review_url").eq("business_id", booking.business_id).maybeSingle();
  reviewUrl = website?.google_review_url?.trim() || undefined;
  if (!reviewUrl) return { ok: true, skipped: true, reason: "google_review_url_missing" };
 }
 const receiptKey = payment?.id ? `payment:${payment.id}` : input.paymentReference ? `booking:${booking.id}:payment:${input.paymentReference}` : `booking:${booking.id}`;
 const eventKey = input.type === "payment_receipt" ? `${receiptKey}${input.forceResend ? `:resend:${crypto.randomUUID()}` : ""}` : `booking:${booking.id}`;
 const event=input.type==="review_request"
  ?await db.rpc("claim_review_request_event",{p_job_id:booking.job_id,p_phone:customer.phone_normalized,p_event_key:eventKey}).maybeSingle()
  :await db.from("job_communication_events").insert({ job_id: booking.job_id, channel: "sms", template_key: input.type, event_key: eventKey, recipient_phone: customer.phone_normalized, status: "queued" }).select("id").single();
 if (event.error?.code === "23505") return { ok: true, duplicate: true };
 if (event.error || !event.data) return { ok: false, error: "SMS event could not be claimed." };
 const claimedEvent=event.data as {id?:string;event_id?:string;claimed?:boolean};
 const eventId=claimedEvent.id??claimedEvent.event_id;
 if(!eventId)return {ok:false,error:"SMS event could not be claimed."};
 if(input.type==="review_request"&&claimedEvent.claimed!==true)return {ok:true,duplicate:true};
 try {
  // This occurs after the durable/idempotent event claim and directly before
  // Twilio. It intentionally re-reads canonical review state on every retry.
  if(input.type==="review_request"){
   if(!booking.customer_id){
    await db.from("job_communication_events").update({status:"suppressed",suppression_reason:"customer_not_found",error_message:"Skipped: customer not found.",processing_started_at:null}).eq("id",eventId);
    return {ok:true,skipped:true,reason:"customer_not_found"};
   }
   const eligibility=await claimGoogleReviewRequestEligibility({eventId,businessId:booking.business_id,customerId:booking.customer_id});
   if(!eligibility.eligible){
    const reason=eligibility.reason??"review_request_ineligible";
    // The RPC marks known permanent reasons; retain an auditable result even if
    // the database/schema is temporarily unavailable.
    await db.from("job_communication_events").update({status:"suppressed",suppression_reason:reason,error_message:`Skipped: ${reason.replaceAll("_"," ")}.`,processing_started_at:null}).eq("id",eventId).eq("status","queued");
    await db.from("bookings").update({review_sms_suppressed_at:new Date().toISOString()}).eq("id",booking.id);
    return {ok:true,skipped:true,reason};
   }
  }
  const rentalDate = first(booking.booking_items)?.rental_date ?? null;
  const rentalItemNames = (booking.booking_items ?? []).flatMap(row => { const name = first(row.inventory_items)?.name?.trim(); return name ? [name] : []; });
  const appUrl=(process.env.NEXT_PUBLIC_SITE_URL||process.env.NEXT_PUBLIC_APP_URL||"").replace(/\/$/,"");
  const receiptUrl=input.type==="payment_receipt"&&appUrl&&booking.receipt_token?`${appUrl}/receipt/${encodeURIComponent(booking.receipt_token)}`:undefined;
  // A receipt is a current account summary, not merely the latest deposit or
  // balance transaction. The canonical booking totals stay correct on retries.
  const receiptPayment = input.type === "payment_receipt" ? { amountCents: input.authoritativePaymentAmountCents == null ? Number(payment?.amount_cents ?? booking.amount_paid_cents ?? 0) : Math.max(0,Math.round(Number(input.authoritativePaymentAmountCents)||0)), balanceDueCents, receiptUrl } : payment ? { amountCents: Number(payment.amount_cents), balanceDueCents, reviewUrl } : input.type === "review_request" ? { amountCents: 0, balanceDueCents: 0, reviewUrl } : undefined;
  const body = rentalLifecycleSmsBody(input.type, business?.name ?? "Your rental business", rentalItemNames, rentalDate, receiptPayment,{outlets:booking.power_outlets_required,unconfigured:Boolean(booking.power_requirements_unconfigured),selection:booking.power_selection,generatorConfirmed:Boolean(booking.generator_coverage_confirmed),snapshot:booking.electrical_snapshot as ElectricalSnapshot|null});
  const sent = await sendTenantTwilioMessage({ businessId: booking.business_id, to: customer.phone_normalized, customerId: booking.customer_id, body, sourceType: `rental_${input.type}`, sourceId: eventId });
  await db.from("job_communication_events").update({ status: "sent", provider_message_id: sent.sid, sent_at: new Date().toISOString(), error_message: null,processing_started_at:null }).eq("id", eventId);
  if (input.type === "reminder" || input.type === "review_request") await db.from("bookings").update({ [input.type === "reminder" ? "reminder_sms_sent_at" : "review_sms_sent_at"]: new Date().toISOString() }).eq("id", booking.id);
  return { ok: true, sid: sent.sid };
 } catch (error) {
  const message = error instanceof Error ? error.message : "SMS send failed.";
  await db.from("job_communication_events").update({ status: "failed", error_message: message.slice(0, 1000),processing_started_at:null }).eq("id", eventId);
  console.error("Rental lifecycle SMS failed", { bookingId: booking.id, businessId: booking.business_id, type: input.type });
  return { ok: false, error: message };
 }
}
