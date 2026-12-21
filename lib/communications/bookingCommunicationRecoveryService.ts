import {isMixedBookingSnapshot,loadRentalBundlePresentation,mixedBookingMayConfirm} from "@/lib/rentalBookingPresentation";
import type {SupabaseClient} from "@supabase/supabase-js";
import {planBookingCommunicationRecovery} from "./bookingRecoveryPlan";
import {bookingCommunicationKinds,type BookingCommunicationKind} from "./bookingCommunicationKinds";
import {BookingRecoveryError} from "./bookingRecoveryError";

const unavailable=()=>new BookingRecoveryError(503,"Recovery evidence could not be verified.");
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readBookingCommunicationRecovery(db:SupabaseClient,businessId:string,bookingId:string){
 if(!uuid.test(bookingId))throw new BookingRecoveryError(400,"Invalid booking ID.");
 const {data:booking,error}=await db.from("bookings")
  .select("id,business_id,job_id,customer_id,booking_number,status,amount_paid_cents,paid_at,sms_consent")
  .eq("business_id",businessId).eq("id",bookingId).maybeSingle();
 if(error)throw unavailable();
 if(!booking||!booking.job_id)throw new BookingRecoveryError(404,"Linked booking not found.");
 const [job,customer,business,events]=await Promise.all([
  db.from("jobs").select("id,job_number").eq("business_id",businessId).eq("id",booking.job_id).eq("is_deleted",false).maybeSingle(),
  db.from("customers").select("id,email,phone_normalized,sms_consent_status").eq("business_id",businessId).eq("id",booking.customer_id).maybeSingle(),
  db.from("businesses").select("id,slug,email,owner_user_id").eq("id",businessId).maybeSingle(),
  db.from("job_communication_events").select("channel,template_key,status,provider_message_id").eq("job_id",booking.job_id),
 ]);
 if(job.error||customer.error||business.error||events.error)throw unavailable();
 if(!job.data||!customer.data||!business.data)throw new BookingRecoveryError(404,"Linked booking not found.");
 const customerData=customer.data,businessData=business.data;
 const phone=customerData.phone_normalized as string|null;
 const [ledger,owner]=await Promise.all([
  phone?db.from("customer_sms_consents").select("status").eq("business_id",businessId).eq("phone_e164",phone).maybeSingle():Promise.resolve({data:null,error:null}),
  !businessData.email?.trim()&&business.data.owner_user_id
   ?db.from("profiles").select("email").eq("id",business.data.owner_user_id).maybeSingle():Promise.resolve({data:null,error:null}),
 ]);
 if(ledger.error||owner.error)throw unavailable();
 const bundle=await loadRentalBundlePresentation(db,businessId,bookingId);
 const underReview=isMixedBookingSnapshot(bundle)&&!await mixedBookingMayConfirm(db,businessId,bookingId,booking.status);
 const plan=planBookingCommunicationRecovery({
  status:booking.status,amountPaid:Number(booking.amount_paid_cents??0),paidAt:booking.paid_at,
  smsConsent:booking.sms_consent===true,phone,customerConsent:customerData.sms_consent_status,
  ledgerConsent:ledger.data?.status,events:events.data??[],
 }).map(item=>{
  if(underReview&&item.eligible)return {...item,eligible:false,reason:"booking_under_review"};
  const missingRecipient=(item.kind==="customer_email"||item.kind==="receipt")&&!customerData.email?.trim()
   ||item.kind==="business_email"&&!businessData.email?.trim()&&!owner.data?.email?.trim();
  return item.eligible&&missingRecipient?{...item,eligible:false,reason:"recipient_unavailable"}:item;
 });
 return {businessId,bookingId,jobId:job.data.id as string,businessSlug:businessData.slug as string,
  bookingNumber:booking.booking_number as number,jobNumber:job.data.job_number as number,plan};
}

export function parseRecoverySend(value:unknown,bookingId:string):BookingCommunicationKind[]{
 if(!value||typeof value!=="object")throw new BookingRecoveryError(400,"Explicit send confirmation required.");
 const body=value as Record<string,unknown>;
 if(body.action!=="send"||body.confirmBookingId!==bookingId||!Array.isArray(body.kinds)||!body.kinds.length||
  body.kinds.length>bookingCommunicationKinds.length||new Set(body.kinds).size!==body.kinds.length||
  body.kinds.some(kind=>!bookingCommunicationKinds.includes(kind as BookingCommunicationKind)))
  throw new BookingRecoveryError(400,"Explicit send confirmation and valid communication kinds are required.");
 return body.kinds as BookingCommunicationKind[];
}

export async function executeBookingCommunicationRecovery(
 snapshot:Awaited<ReturnType<typeof readBookingCommunicationRecovery>>,
 kinds:BookingCommunicationKind[],
 deliver:(input:{businessId:string;bookingId:string;jobId:string;businessSlug:string;kinds:BookingCommunicationKind[]})=>Promise<{kind:BookingCommunicationKind;ok:boolean}[]>,
){
 if(!kinds.length||kinds.some(kind=>!snapshot.plan.some(item=>item.kind===kind&&item.eligible)))
  throw new BookingRecoveryError(409,"A selected communication is no longer eligible. Refresh the preview.");
 return deliver({businessId:snapshot.businessId,bookingId:snapshot.bookingId,jobId:snapshot.jobId,
  businessSlug:snapshot.businessSlug,kinds});
}

export function publicRecoveryPreview(snapshot:Awaited<ReturnType<typeof readBookingCommunicationRecovery>>){
 return {bookingId:snapshot.bookingId,jobId:snapshot.jobId,bookingNumber:snapshot.bookingNumber,
  jobNumber:snapshot.jobNumber,plan:snapshot.plan};
}
