import {createHash} from "node:crypto";

type BookingEvidence={businessId:string;bookingId:string;jobId:string|null;totalCents:number;amountPaidCents:number;refundedCents:number;balanceDueCents:number;taxCents:number;taxSnapshot:unknown};
type PaymentEvidence={id:string;businessId:string;bookingId:string|null;jobId:string|null;status:string;amountCents:number;refundedCents:number};
type InvoiceEvidence={id:string;businessId:string;jobId:string;status:string;isDeleted:boolean;totalCents:number;amountPaidCents:number;balanceDueCents:number};
type TaxEvidence={version?:unknown;lines?:unknown};

const cents=(value:number)=>Number.isSafeInteger(value)&&value>=0;
const canonical=(value:unknown):string=>Array.isArray(value)?`[${value.map(canonical).join(",")}]`:value&&typeof value==="object"
 ?`{${Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>`${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`:JSON.stringify(value);
const fingerprint=(value:unknown)=>createHash("sha256").update(canonical(value)).digest("hex");

/** Read-only evidence for a future paid setup commit. No payment, invoice or refund writes. */
export function preparePaidSetupAmendmentPlan(input:{
 booking:BookingEvidence;acceptedOriginalTaxSnapshot:unknown;proposed:{totalCents:number;taxCents:number;taxSnapshot:unknown};
 payments:readonly PaymentEvidence[];pendingRefundCents:number;invoices:readonly InvoiceEvidence[];
}){
 const {booking,proposed}=input;
 if(![booking.totalCents,booking.amountPaidCents,booking.refundedCents,booking.balanceDueCents,booking.taxCents,
  proposed.totalCents,proposed.taxCents,input.pendingRefundCents].every(cents))throw Error("Amendment financial evidence is invalid.");
 if(booking.amountPaidCents===0)throw Error("Paid amendment planning requires an existing payment.");
 if(fingerprint(booking.taxSnapshot)!==fingerprint(input.acceptedOriginalTaxSnapshot))throw Error("Accepted tax evidence is stale.");
 const tax=proposed.taxSnapshot as TaxEvidence|null;
 if(!tax||tax.version!==2||!Array.isArray(tax.lines)||tax.lines.some(line=>!line||typeof line!=="object"||!cents(Number((line as {taxCents?:unknown}).taxCents))))
  throw Error("Versioned proposed tax evidence is required.");
 const lineTax=tax.lines.reduce((sum:number,line)=>sum+Number((line as {taxCents:number}).taxCents),0);
 if(!Number.isSafeInteger(lineTax)||lineTax!==proposed.taxCents)throw Error("Proposed tax lines do not reconcile.");
 const matching=(payment:PaymentEvidence)=>payment.businessId===booking.businessId&&
  (payment.bookingId===booking.bookingId||Boolean(booking.jobId&&payment.jobId===booking.jobId));
 if(input.payments.some(payment=>!matching(payment)||!cents(payment.amountCents)||!cents(payment.refundedCents)||payment.refundedCents>payment.amountCents)||
  new Set(input.payments.map(payment=>payment.id)).size!==input.payments.length)throw Error("Payment identity or amounts do not reconcile.");
 if(input.payments.some(payment=>!["succeeded","partially_refunded","refunded"].includes(payment.status)))throw Error("A concurrent or unsupported payment is present.");
 const grossPaidCents=input.payments.reduce((sum,payment)=>sum+payment.amountCents,0);
 const refundedCents=input.payments.reduce((sum,payment)=>sum+payment.refundedCents,0);
 const netCollectedCents=grossPaidCents-refundedCents;
 if(![grossPaidCents,refundedCents,netCollectedCents].every(cents)||grossPaidCents!==booking.amountPaidCents||refundedCents!==booking.refundedCents||
  booking.balanceDueCents!==Math.max(0,booking.totalCents-netCollectedCents))throw Error("Booking and payment ledger changed; refresh the amendment.");
 if(input.pendingRefundCents>0)throw Error("A pending refund claim requires financial review.");
 const activeInvoices=input.invoices.filter(invoice=>!invoice.isDeleted&&invoice.status!=="void");
 if(activeInvoices.some(invoice=>invoice.businessId!==booking.businessId||invoice.jobId!==booking.jobId)||activeInvoices.length>1)
  throw Error("Invoice identity requires financial review.");
 const invoice=activeInvoices[0];
 if(invoice&&(![invoice.totalCents,invoice.amountPaidCents,invoice.balanceDueCents].every(cents)||invoice.totalCents!==booking.totalCents||
  invoice.amountPaidCents!==grossPaidCents||invoice.balanceDueCents!==booking.balanceDueCents))
  throw Error("Existing invoice and booking payments do not reconcile.");
 const originalOutstandingCents=booking.balanceDueCents;
 const revisedOutstandingCents=Math.max(0,proposed.totalCents-netCollectedCents);
 const collectedOverpaymentCents=Math.max(0,netCollectedCents-proposed.totalCents);
 return {
  bookingId:booking.bookingId,originalTaxFingerprint:fingerprint(booking.taxSnapshot),proposedTaxFingerprint:fingerprint(proposed.taxSnapshot),
  originalTotalCents:booking.totalCents,proposedTotalCents:proposed.totalCents,grossPaidCents,refundedCents,netCollectedCents,
  originalOutstandingCents,revisedOutstandingCents,additionalAmountDueCents:Math.max(0,revisedOutstandingCents-originalOutstandingCents),
  collectedOverpaymentCents,customerAcceptanceRequired:true as const,
  renewedCollectionAuthorizationRequired:proposed.totalCents>booking.totalCents&&revisedOutstandingCents>originalOutstandingCents,
  manualFinancialReviewRequired:refundedCents>0||collectedOverpaymentCents>0,
  invoiceId:invoice?.id??null,invoiceAction:invoice?"preserve_and_issue_adjustment" as const:"preserve_payment_history" as const,
  refundDispatchAllowed:false as const,paidExecutionEnabled:false as const,
 };
}
