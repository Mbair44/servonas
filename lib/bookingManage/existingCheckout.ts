import type {SupabaseClient} from "@supabase/supabase-js";
import type Stripe from "stripe";
import {paymentDiagnostic} from "./paymentDiagnostics";

export const checkoutReviewMessage="This payment link is no longer available for this booking. Please contact the rental business to review your balance.";
export const checkoutExpiredMessage="This checkout has expired. Please contact the rental business for a new payment request.";

type Booking = {
 id:string;business_id:string;job_id:string|null;status:string;updated_at:string;
 total_cents:number;subtotal_cents?:number;discount_cents?:number;tax_cents?:number;
 assisted_pricing_snapshot?:{rentalAmendmentCurrent?:{revisionId?:string;subtotalCents?:number;discountCents?:number;taxCents?:number;totalCents?:number}};
 amount_paid_cents:number|null;refunded_cents:number|null;
 balance_due_cents:number;payment_reconciliation_status:string|null;
};
type Claim={id:string;session_id:string|null;amount_cents:number;created_at:string};
type RevisionEvidence={revisionId:string;revisionCreatedAt:string;adjustmentCreatedAt:string;taxVerified:boolean;noInterveningChanges:boolean};
type Snapshot={booking:Booking;claim:Claim;account:string;blocked:boolean;gross:number;refunded:number;revisionEvidence?:RevisionEvidence|null};

// A booking timestamp also advances for operational updates. Only accept a later
// timestamp when the committed financial revision and audit trail corroborate it.
function corroboratedRevision(s:Snapshot,claimed:number){
 const e=s.revisionEvidence,b=s.booking,a=b.assisted_pricing_snapshot?.rentalAmendmentCurrent;
 return Boolean(e&&a&&e.taxVerified&&e.noInterveningChanges&&a.revisionId===e.revisionId&&
  Number.isFinite(Date.parse(e.revisionCreatedAt))&&Date.parse(e.revisionCreatedAt)<=claimed&&
  Number.isFinite(Date.parse(e.adjustmentCreatedAt))&&Date.parse(e.adjustmentCreatedAt)<=claimed&&
  Number.isSafeInteger(a.subtotalCents)&&a.subtotalCents===b.subtotal_cents&&
  Number.isSafeInteger(a.discountCents)&&a.discountCents===b.discount_cents&&
  Number.isSafeInteger(a.taxCents)&&a.taxCents===b.tax_cents&&a.totalCents===b.total_cents);
}

export type CheckoutRejectionReason="booking_status"|"financial_review"|"balance_mismatch"|
 "ledger_mismatch"|"revision_unverified"|"claim_unavailable";

export function checkoutRejectionReason(s:Snapshot):CheckoutRejectionReason|null{
 const b=s.booking, amount=Number(s.claim.amount_cents);
 const updated=Date.parse(b.updated_at), claimed=Date.parse(s.claim.created_at);
 if(!["confirmed","paid","completed"].includes(b.status))return "booking_status";
 if(s.blocked||b.payment_reconciliation_status!=="clear")return "financial_review";
 if(!Number.isSafeInteger(amount)||amount<=0||Number(b.balance_due_cents)!==amount||
    Number(b.total_cents)-s.gross+s.refunded!==amount)return "balance_mismatch";
 if(Number(b.amount_paid_cents??0)!==s.gross||Number(b.refunded_cents??0)!==s.refunded)return "ledger_mismatch";
 if(!Number.isFinite(updated)||!Number.isFinite(claimed)||(updated>claimed&&!corroboratedRevision(s,claimed)))
  return "revision_unverified";
 if(!s.claim.session_id||!s.account)return "claim_unavailable";
 return null;
}
export function checkoutSnapshotEligible(s:Snapshot){return checkoutRejectionReason(s)===null;}

export function verifiedExistingCheckout(s:Snapshot,session:Stripe.Checkout.Session,now=Date.now()){
 if(!checkoutSnapshotEligible(s))return null;
 return paymentDiagnostic(session,{sessionId:s.claim.session_id!,businessId:s.booking.business_id,
  bookingId:s.booking.id,amount:Number(s.claim.amount_cents),now}).checkoutUrl;
}

export function sameCheckoutSnapshot(a:Snapshot,b:Snapshot){
 return JSON.stringify(a)===JSON.stringify(b);
}

// All lookups derive from the resolved token. Any missing evidence fails closed.
export async function readCheckoutSnapshot(db:SupabaseClient,business:string,bookingId:string):Promise<Snapshot|null>{
 const {error:lockError}=await db.rpc("lock_booking_financial_operations",{p_business_id:business,p_booking_id:bookingId});
 if(lockError)return null;
 const [br,cr,ar]=await Promise.all([
  db.from("bookings").select("id,business_id,job_id,status,updated_at,total_cents,subtotal_cents,discount_cents,tax_cents,assisted_pricing_snapshot,amount_paid_cents,refunded_cents,balance_due_cents,payment_reconciliation_status").eq("business_id",business).eq("id",bookingId).maybeSingle(),
  db.from("p0_booking_checkout_claims").select("id,session_id,amount_cents,created_at").eq("business_id",business).eq("booking_id",bookingId).eq("status","active").maybeSingle(),
  db.from("business_payment_accounts").select("provider_account_id,charges_enabled,onboarding_status,payouts_enabled").eq("business_id",business).eq("provider","stripe").maybeSingle()
 ]);
 if(br.error||cr.error||ar.error||!br.data||!cr.data?.session_id||!ar.data?.provider_account_id||
   !ar.data.charges_enabled||ar.data.onboarding_status!=="complete"||!ar.data.payouts_enabled)return null;
 const booking=br.data as Booking,claim=cr.data as Claim;
 const scope=booking.job_id?`booking_id.eq.${bookingId},job_id.eq.${booking.job_id}`:`booking_id.eq.${bookingId}`;
 const [ledger,refunds,deposits,operations,adjustments,amendments]=await Promise.all([
  db.from("payments").select("id,status,amount_cents,refunded_amount_cents").eq("business_id",business).or(scope),
  db.from("booking_amendment_refund_intents").select("id").eq("business_id",business).eq("booking_id",bookingId).in("status",["pending","processing","manual_review","unknown"]).limit(1),
  db.from("rental_deposit_checkout_attempts").select("id").eq("business_id",business).eq("booking_id",bookingId).is("retired_at",null).limit(1),
  booking.job_id?db.from("completed_job_payment_operations").select("id").eq("business_id",business).eq("job_id",booking.job_id).in("status",["ready","provider_pending","processing","requires_action","quarantined"]).limit(1):Promise.resolve({data:[],error:null}),
  db.from("booking_amendment_financial_adjustments").select("id").eq("business_id",business).eq("booking_id",bookingId).gt("created_at",claim.created_at).limit(1),
  db.from("booking_amendments").select("id").eq("business_id",business).eq("booking_id",bookingId).in("status",["pending_payment","payment_processing"]).limit(1)
 ]);
 const payments=ledger.data??[];
 const settled=payments.filter(p=>["succeeded","partially_refunded","refunded"].includes(p.status));
 const ids=settled.map(p=>p.id);
 const paymentRefunds=ids.length?await db.from("payment_refunds").select("id").eq("business_id",business).in("payment_id",ids).eq("status","pending").limit(1):{data:[],error:null};
 const blocked=Boolean(ledger.error||refunds.error||deposits.error||operations.error||adjustments.error||amendments.error||paymentRefunds.error||
  payments.some(p=>["pending","processing","requires_action"].includes(p.status))||
  refunds.data?.length||deposits.data?.length||operations.data?.length||adjustments.data?.length||amendments.data?.length||paymentRefunds.data?.length);
 let revisionEvidence:RevisionEvidence|null=null;
 if(Date.parse(booking.updated_at)>Date.parse(claim.created_at)){
  const revisionId=booking.assisted_pricing_snapshot?.rentalAmendmentCurrent?.revisionId;
  if(revisionId&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(revisionId)){
   const [revision,adjustment,audit]=await Promise.all([
    db.from("booking_amendment_revisions").select("id,created_at").eq("business_id",business).eq("booking_id",bookingId)
     .eq("status","committed").order("created_at",{ascending:false}).limit(1).maybeSingle(),
    db.from("booking_amendment_financial_adjustments").select("created_at,tax_reconciliation_status")
     .eq("business_id",business).eq("booking_id",bookingId).eq("revision_id",revisionId).maybeSingle(),
    db.from("booking_change_audit").select("change_type,payment_reference,new_values")
     .eq("business_id",business).eq("booking_id",bookingId).gt("created_at",claim.created_at).limit(101)
   ]);
   if(!revision.error&&!adjustment.error&&!audit.error&&revision.data?.id===revisionId&&adjustment.data){
    const safeAudit=(row:{change_type:string;payment_reference:string|null;new_values:Record<string,unknown>})=>
     ["payment_diagnostic_access","manage_link_generate","manage_link_copy"].includes(row.change_type)||
     (row.change_type==="balance_payment_started"&&row.payment_reference===claim.session_id&&
       Number(row.new_values?.amount_cents)===Number(claim.amount_cents));
    revisionEvidence={revisionId,revisionCreatedAt:revision.data.created_at,adjustmentCreatedAt:adjustment.data.created_at,
     taxVerified:adjustment.data.tax_reconciliation_status==="verified",
     noInterveningChanges:(audit.data?.length??101)<101&&Boolean(audit.data?.every(safeAudit))&&
      Boolean(audit.data?.some((row:{change_type:string})=>row.change_type==="balance_payment_started"))};
   }
  }
 }
 return {booking,claim,account:ar.data.provider_account_id,blocked,revisionEvidence,
  gross:settled.reduce((n,p)=>n+Number(p.amount_cents),0),
  refunded:settled.reduce((n,p)=>n+Number(p.refunded_amount_cents??0),0)};
}
