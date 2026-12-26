import {bookingManageTokenHash} from "./tokenHash";
import {reviewDeliveryChange,saveOperationalDeliveryChange} from "./deliveryChangeAssessment";
import type {ManagedDeliveryAddress} from "./deliveryAddress";

export function deliveryFinancialPreview(booking:any,fee:number,tax:number) {
 const snapshot=booking.tax_snapshot, lines=Array.isArray(snapshot?.lines)?snapshot.lines.filter((l:any)=>l.id==="delivery"):[];
 const oldFee=booking.delivery_fee_cents, oldTax=lines[0]?.taxCents;
 const amounts=[oldFee,oldTax,fee,tax,booking.subtotal_cents,booking.discount_cents,booking.tax_cents,
  booking.total_cents,booking.amount_paid_cents,booking.refunded_cents??0,booking.balance_due_cents];
 if(!amounts.every(x=>Number.isSafeInteger(x)&&x>=0)||lines.length!==1||
   lines[0].amountCents!==oldFee||(lines[0].discountCents??0)!==0||
   snapshot?.settings?.displayMode!=="exclusive"||snapshot?.taxLifecycle||
   (snapshot?.settings?.taxEnabled&&snapshot?.settings?.calculationMethod!=="manual"&&tax>0)||
   booking.total_cents!==booking.subtotal_cents-booking.discount_cents+oldFee+booking.tax_cents||
   booking.balance_due_cents!==Math.max(0,booking.total_cents-booking.amount_paid_cents+(booking.refunded_cents??0))||
   oldTax>booking.tax_cents)return null;
 const totalCents=booking.total_cents-oldFee-oldTax+fee+tax;
 const balanceDueCents=totalCents-booking.amount_paid_cents+(booking.refunded_cents??0);
 if(!Number.isSafeInteger(totalCents)||totalCents<0||balanceDueCents<0)return null;
 return {totalCents,balanceDueCents,differenceCents:totalCents-booking.total_cents};
}

export async function previewCustomerDeliveryAmendment(db:any,businessId:string,bookingId:string,address:ManagedDeliveryAddress) {
 const result=await reviewDeliveryChange(db,businessId,bookingId,address);
 const financial=deliveryFinancialPreview(result.booking,result.assessment.delivery.feeCents,result.assessment.delivery.taxCents);
 const invoice=result.financialContext.invoice;
 const eligible=!result.financialContext.mixed&&(!invoice||(invoice.status==="draft"&&invoice.currency==="USD"&&
  invoice.amount_paid_cents===0&&invoice.amount_refunded_cents===0&&result.booking.amount_paid_cents===0&&
  invoice.grand_total_cents===result.booking.total_cents&&invoice.balance_due_cents===result.booking.balance_due_cents));
 return {...result.assessment,...(financial??{}),financialConfirmationAvailable:Boolean(result.quote&&financial&&eligible)};
}

/** The bearer link and the freshly recomputed quote are checked again in the
 * transaction. The browser can submit only its address and reviewed hash. */
export async function confirmCustomerDeliveryAmendment(db:any,businessId:string,bookingId:string,token:string,
 address:ManagedDeliveryAddress,reviewHash:string,accepted:boolean) {
 const {booking,assessment,quote,financialContext}=await reviewDeliveryChange(db,businessId,bookingId,address);
 if(assessment.reviewHash!==reviewHash)throw Error("The address or booking changed. Review it again.");
 if(assessment.disposition==="operational_confirmation")return saveOperationalDeliveryChange(db,businessId,bookingId,address,reviewHash);
 if(financialContext.mixed||!accepted||!quote||!deliveryFinancialPreview(booking,quote.feeCents,quote.taxCents))
  throw Error("This change requires financial review by the business.");
 const {snapshot}=quote;
 const payload={address:assessment.address,feeCents:quote.feeCents,taxCents:quote.taxCents,taxable:quote.taxable,
  distanceMiles:quote.distanceMiles,insideServiceArea:quote.insideServiceArea,rule:snapshot.rule,origin:snapshot.origin,destination:snapshot.destination,
  pricingMethod:snapshot.pricingMethod,provider:snapshot.provider,providerMetadata:snapshot.providerMetadata};
 const {data,error}=await db.rpc("commit_customer_delivery_amendment",{p_business:businessId,p_booking:bookingId,
  p_token_hash:bookingManageTokenHash(token),p_base:booking.updated_at,p_quote:payload,p_key:`delivery:${reviewHash}`});
 if(error||!data?.committed)throw Error("This change could not be committed. Refresh the quote or contact the business.");
 return {ok:true,balanceDueCents:data.balanceDueCents,revisionId:data.revisionId};
}
