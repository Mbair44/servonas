import {createHash} from "node:crypto";
import {resolveManagedDeliveryAddress,type ManagedDeliveryAddress} from "./deliveryAddress";

type Address = {line1:string;line2?:string;city:string;state:string;postalCode:string;country?:string};
type Booking = {
 id:string; business_id:string; job_id:string|null; status:string; updated_at:string;
 delivery_fee_cents:number|null; delivery_rule_snapshot:{taxCents?:number}|null;
 tax_snapshot:{settings?:{taxEnabled?:boolean};taxLifecycle?:unknown}|null;
 final_payment_authorized_at?:string|null;
};
export type DeliveryAssessment = {
 address:Address; oldDeliveryFeeCents:number; delivery:{feeCents:number;taxCents:number;distanceMiles?:number;ruleLabel?:string};
 disposition:"operational_confirmation"|"amendment_review"; reviewHash:string;
};

/** Only an unchanged financial obligation with tax explicitly disabled can use
 * the operational path. Every other case needs a financial revision. */
export function assessDeliveryChange(booking:Booking,address:Address,quote:{
 feeCents:number;taxCents:number;distanceMiles?:number;ruleLabel?:string
}):DeliveryAssessment {
 if (!booking.updated_at || !Number.isSafeInteger(quote.feeCents) || quote.feeCents<0 ||
     !Number.isSafeInteger(quote.taxCents) || quote.taxCents<0) throw Error("Delivery pricing requires review.");
 const oldFee=booking.delivery_fee_cents;
 const oldTax=booking.delivery_rule_snapshot?.taxCents;
 const unchanged=booking.status==="confirmed" && !booking.job_id && !address.line2 && Number.isSafeInteger(oldFee) && oldFee===quote.feeCents &&
   (oldTax??0)===0 && quote.taxCents===0 && booking.tax_snapshot?.settings?.taxEnabled===false &&
   !booking.tax_snapshot?.taxLifecycle && !booking.final_payment_authorized_at;
 const disposition=unchanged?"operational_confirmation":"amendment_review";
 const normalized={line1:address.line1,line2:address.line2??"",city:address.city,state:address.state,
   postalCode:address.postalCode,country:address.country??"US"};
 const reviewHash=createHash("sha256").update(JSON.stringify([
   booking.business_id,booking.id,booking.updated_at,normalized,oldFee,oldTax??null,
   quote.feeCents,quote.taxCents,disposition
 ])).digest("hex");
 return {address:normalized,oldDeliveryFeeCents:Number(oldFee??0),delivery:quote,disposition,reviewHash};
}

export async function reviewDeliveryChange(db:any,businessId:string,bookingId:string,input:ManagedDeliveryAddress,
 resolve:typeof resolveManagedDeliveryAddress=resolveManagedDeliveryAddress) {
 const {data:booking,error}=await db.from("bookings")
  .select("id,business_id,job_id,status,updated_at,subtotal_cents,discount_cents,tax_cents,total_cents,amount_paid_cents,refunded_cents,balance_due_cents,delivery_fee_cents,delivery_rule_snapshot,tax_snapshot,final_payment_authorized_at")
  .eq("id",bookingId).eq("business_id",businessId).maybeSingle();
 if(error||!booking||!["pending_payment","paid","confirmed"].includes(booking.status))throw Error("This booking can no longer be updated online.");
 const [bundle,mixed,invoice]=await Promise.all([
  db.from("booking_bundle_selections").select("bundle_snapshot").eq("business_id",businessId).eq("booking_id",bookingId).maybeSingle(),
  db.from("mixed_checkout_payment_state").select("booking_id").eq("business_id",businessId).eq("booking_id",bookingId).maybeSingle(),
  booking.job_id?db.from("invoices").select("id,status,currency,amount_paid_cents,amount_refunded_cents,grand_total_cents,balance_due_cents").eq("business_id",businessId).eq("job_id",booking.job_id).not("status","in","(void)").maybeSingle():Promise.resolve({data:null,error:null})
 ]);
 if(bundle.error||mixed.error||invoice.error)throw Error("This booking requires a business review.");
 const {destination,quote}=await resolve(db,businessId,input);
 const address={line1:destination.streetAddress,line2:destination.unit,city:destination.city,state:destination.state,
   postalCode:destination.postalCode,country:destination.country};
 let assessment=assessDeliveryChange(booking,address,{feeCents:Number(quote?.feeCents??0),taxCents:Number(quote?.taxCents??0),
   distanceMiles:quote?.distanceMiles,ruleLabel:quote?.ruleLabel});
 // Linked and mixed bookings may review the quote, but require an atomic
 // amendment before any address or financial state can be changed.
 if(bundle.data?.bundle_snapshot?.version===2||mixed.data||invoice.data){
  assessment={...assessment,disposition:"amendment_review",
   reviewHash:createHash("sha256").update(JSON.stringify([assessment.reviewHash,
    bundle.data?.bundle_snapshot?.version??null,Boolean(mixed.data),invoice.data?.id??null])).digest("hex")};
 }
 return {booking,assessment,quote,financialContext:{mixed:Boolean(mixed.data),invoice:invoice.data}};
}

/** Save only the unlinked operational case. Linked job/location changes need
 * an atomic synchronization contract, and financial changes need #39/#136. */
export async function saveOperationalDeliveryChange(db:any,businessId:string,bookingId:string,
 input:ManagedDeliveryAddress,reviewHash:string,resolve:typeof resolveManagedDeliveryAddress=resolveManagedDeliveryAddress){
 const {booking,assessment,quote}=await reviewDeliveryChange(db,businessId,bookingId,input,resolve);
 if(assessment.reviewHash!==reviewHash)throw Error("The address or booking changed. Review it again.");
 if(assessment.disposition!=="operational_confirmation"||booking.job_id)
  throw Error("Please contact the business for a booking amendment review.");
 const a=assessment.address;
 // The revision predicate prevents overwriting a concurrent booking change.
 const {data,error}=await db.from("bookings").update({delivery_address:a.line1,
  delivery_city:a.city,delivery_state:a.state,delivery_zip:a.postalCode,
  ...(quote?{
   delivery_distance_miles:quote.distanceMiles,
   delivery_pricing_method:quote.snapshot.pricingMethod,
   delivery_rule_snapshot:{...quote.snapshot.rule,taxable:quote.taxable,taxCents:quote.taxCents,
    taxRateBasisPoints:quote.snapshot.rule.taxRateBasisPoints??null},
   delivery_origin_snapshot:quote.snapshot.origin,delivery_destination_snapshot:quote.snapshot.destination,
   delivery_inside_service_area:quote.insideServiceArea,delivery_calculated_at:quote.snapshot.calculatedAt,
   delivery_provider:quote.snapshot.provider,delivery_provider_metadata:quote.snapshot.providerMetadata
  }:{})
 })
  .eq("business_id",businessId).eq("id",bookingId).eq("updated_at",booking.updated_at)
  .is("job_id",null).select("id,balance_due_cents").maybeSingle();
 if(error||!data)throw Error("The booking changed or could not be saved. Review it again.");
 return {ok:true,balanceDueCents:Number(data.balance_due_cents??0)};
}
