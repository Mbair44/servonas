import type {SupabaseClient} from "@supabase/supabase-js";

export type EvidencePayment={
 id:string;business_id:string;booking_id:string|null;job_id:string|null;invoice_id:string|null;
 provider:string;status:string;amount_cents:number;refunded_amount_cents:number;currency:string;
 provider_account_id:string|null;provider_payment_intent_id:string|null;provider_charge_id:string|null;
 payment_method_type:string|null;created_at:string;paid_at:string|null;received_at:string|null;
 recorded_by:string|null;offline_reference:string|null;offline_notes:string|null;void_reason:string|null;provider_receipt_url:string|null;
};
export type EvidenceRefund={id:string;payment_id:string;amount_cents:number;status:string;refund_method:string;reason:string|null;requested_by:string|null;requested_at:string;completed_at:string|null;offline_reference:string|null;failure_message:string|null};
type Totals={id:string;job_id:string|null;amount_paid_cents:number;amount_refunded_cents:number;balance_due_cents:number;grand_total_cents:number;currency:string};
type Booking={id:string;job_id:string|null;amount_paid_cents:number;refunded_cents:number;balance_due_cents:number;total_cents:number};
const collected=(s:string)=>["succeeded","partially_refunded","refunded"].includes(s);
export function reconcileInvoiceRefundEvidence(invoice:Totals|null,booking:Booking|null,payments:EvidencePayment[],refunds:EvidenceRefund[],associationIssues:string[]=[]){
 const issues=[...associationIssues],seen=new Set<string>();
 let gross=0,refunded=0;
 for(const p of payments){
  if(!collected(p.status))continue;
  if(!Number.isSafeInteger(p.amount_cents)||p.amount_cents<0||!Number.isSafeInteger(p.refunded_amount_cents)||p.refunded_amount_cents<0||p.refunded_amount_cents>p.amount_cents){issues.push("Invalid payment amounts.");continue;}
  const identity=p.provider==="stripe"?(p.provider_account_id&&p.provider_payment_intent_id?`${p.provider_account_id}:${p.provider_payment_intent_id}`:null):null;
  if(p.provider==="stripe"&&!identity)issues.push("A Stripe payment lacks its account or payment intent.");
  if(identity){if(seen.has(identity)){issues.push("Duplicate Stripe payment identity.");continue;}seen.add(identity);}
  const ledger=refunds.filter(r=>r.payment_id===p.id&&r.status==="succeeded").reduce((n,r)=>n+r.amount_cents,0);
  if(ledger!==p.refunded_amount_cents)issues.push("Payment refund totals disagree with refund records.");
  gross+=p.amount_cents;refunded+=p.refunded_amount_cents;
 }
 const net=gross-refunded;
 if(invoice&&(gross!==invoice.amount_paid_cents||refunded!==invoice.amount_refunded_cents||
  Math.max(0,invoice.grand_total_cents-net)!==invoice.balance_due_cents))issues.push("Invoice totals disagree with the payment ledger.");
 if(booking&&(gross!==booking.amount_paid_cents||refunded!==booking.refunded_cents||
  Math.max(0,booking.total_cents-net)!==booking.balance_due_cents))issues.push("Booking totals disagree with the payment ledger.");
 if(invoice&&booking&&invoice.grand_total_cents!==booking.total_cents)issues.push("Invoice and booking totals disagree.");
 return {gross,refunded,net,issues:[...new Set(issues)],reconciled:issues.length===0};
}

export async function loadInvoiceRefundEvidence(db:SupabaseClient,businessId:string,anchor:{invoiceId?:string;bookingId?:string}){
 const invoiceFields="id,job_id,amount_paid_cents,amount_refunded_cents,balance_due_cents,grand_total_cents,currency";
 const bookingFields="id,job_id,amount_paid_cents,refunded_cents,balance_due_cents,total_cents";
 const issues:string[]=[];
 let invoice:Totals|null=null,booking:Booking|null=null;
 if(anchor.invoiceId){
  const r=await db.from("invoices").select(invoiceFields).eq("business_id",businessId).eq("id",anchor.invoiceId).eq("is_deleted",false).maybeSingle();
  if(r.error||!r.data)throw Error("Invoice evidence unavailable.");
  invoice=r.data as unknown as Totals;
 }
 if(anchor.bookingId){
  const r=await db.from("bookings").select(bookingFields).eq("business_id",businessId).eq("id",anchor.bookingId).maybeSingle();
  if(r.error||!r.data)throw Error("Booking evidence unavailable.");
  booking=r.data as unknown as Booking;
 }
 const job=invoice?.job_id??booking?.job_id;
 if(job){
  const [bs,is]=await Promise.all([
   db.from("bookings").select(bookingFields).eq("business_id",businessId).eq("job_id",job),
   db.from("invoices").select(invoiceFields).eq("business_id",businessId).eq("job_id",job).eq("is_deleted",false),
  ]);
  if(bs.error||is.error)throw Error("Payment associations unavailable.");
  if((bs.data?.length??0)>1||(is.data?.length??0)>1)issues.push("Multiple bookings or invoices share this job. Review associations.");
  if(!booking&&bs.data?.length===1)booking=bs.data[0] as unknown as Booking;
  if(!invoice&&is.data?.length===1)invoice=is.data[0] as unknown as Totals;
 }
 if(invoice&&booking&&invoice.job_id!==booking.job_id)issues.push("Invoice and booking associations disagree.");
 const filters=[invoice&&`invoice_id.eq.${invoice.id}`,booking&&`booking_id.eq.${booking.id}`,job&&`job_id.eq.${job}`].filter(Boolean);
 if(!filters.length)throw Error("Payment association unavailable.");
 const fields="id,business_id,booking_id,job_id,invoice_id,provider,status,amount_cents,refunded_amount_cents,currency,provider_account_id,provider_payment_intent_id,provider_charge_id,payment_method_type,created_at,paid_at,received_at,recorded_by,offline_reference,offline_notes,void_reason,provider_receipt_url";
 const p=await db.from("payments").select(fields).eq("business_id",businessId).or(filters.join(",")).order("created_at",{ascending:false});
 if(p.error)throw Error("Payment evidence unavailable.");
 const payments=(p.data??[]) as unknown as EvidencePayment[];
 for(const row of payments){
  if((row.invoice_id&&row.invoice_id!==invoice?.id)||(row.booking_id&&row.booking_id!==booking?.id)||(row.job_id&&row.job_id!==job))
   issues.push("A payment has conflicting associations.");
  if(invoice&&row.currency.trim()!==invoice.currency.trim())issues.push("Payment currency differs from invoice.");
 }
 const r=payments.length?await db.from("payment_refunds").select("id,payment_id,amount_cents,status,refund_method,reason,requested_by,requested_at,completed_at,offline_reference,failure_message")
  .eq("business_id",businessId).in("payment_id",payments.map(x=>x.id)).order("requested_at",{ascending:false}):{data:[],error:null};
 if(r.error)throw Error("Refund evidence unavailable.");
 const refunds=(r.data??[]) as unknown as EvidenceRefund[];
 return {invoice,booking,payments,refunds,...reconcileInvoiceRefundEvidence(invoice,booking,payments,refunds,issues)};
}
