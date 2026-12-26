import RefundActivityHistory from "@/components/RefundActivityHistory";
import FinancialEvidenceSummary from "@/components/FinancialEvidenceSummary";
import {refundActivity} from "@/lib/financial/refundActivity";
import {notFound} from "next/navigation";
import Link from "next/link";
import {requireFinancialAdministrationCapability} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {formatCents} from "@/lib/financial/priceBook";
import {refundableCents,canReviewRefunds} from "@/lib/financial/refundReview";
import {loadInvoiceRefundEvidence} from "@/lib/financial/invoiceRefundEvidence";
import RefundReviewForm from "@/components/RefundReviewForm";
import {submitRefundReview} from "../actions";

export default async function RefundReviewPage({params,searchParams}:{params:Promise<{businessSlug:string;bookingId:string}>;searchParams:Promise<{error?:string;saved?:string}>}){
 const {businessSlug,bookingId}=await params,q=await searchParams;
 const {business,role,isPlatformAdmin,supabase}=await requireFinancialAdministrationCapability(businessSlug,"invoices");
 if(!canReviewRefunds(role,isPlatformAdmin)||!/^[0-9a-f-]{36}$/i.test(bookingId))notFound();
 const {data:b,error}=await supabase.from("bookings").select("id,booking_number,tax_snapshot,tax_cents,total_cents").eq("business_id",business.id).eq("id",bookingId).maybeSingle();
 if(error||!b)notFound();
 const evidence=await loadInvoiceRefundEvidence(supabase,business.id,{bookingId});
 const admin=getSupabaseAdmin();
 if(!admin)throw Error("Tax evidence unavailable.");
 const [tax,requests,intents,latestAdjustment]=await Promise.all([
  admin.from("stripe_tax_lifecycle_jobs").select("id,kind,status,payload").eq("business_id",business.id).eq("booking_id",bookingId).in("kind",["booking","amendment"]),
  evidence.payments.length?supabase.from("refund_review_requests").select("*").eq("business_id",business.id).in("payment_id",evidence.payments.map(p=>p.id)):Promise.resolve({data:[],error:null}),
  supabase.from("booking_amendment_refund_intents").select("id,payment_id,allocation_cents,status").eq("business_id",business.id).eq("booking_id",bookingId).in("status",["pending","manual_review"]),
  supabase.from("booking_amendment_invoice_adjustments").select("id,collected_overpayment_cents,revised_total_cents,net_collected_cents").eq("business_id",business.id).eq("booking_id",bookingId).order("created_at",{ascending:false}).limit(1).maybeSingle(),
 ]);
 if(tax.error||requests.error||intents.error||latestAdjustment.error)throw Error("Refund evidence unavailable.");
 const ids=(requests.data??[]).map(r=>r.id);
 const events=ids.length?await supabase.from("refund_review_events").select("id,request_id,event,actor_id,created_at").eq("business_id",business.id).in("request_id",ids).order("created_at"):{data:[],error:null};
 if(events.error)throw Error("Refund history unavailable.");
 const activity=refundActivity(evidence.refunds,events.data??[]);
 const sources=(tax.data??[]).map(j=>({id:j.id,label:`${j.kind} · ${j.status}`,displayMode:j.payload?.displayMode,lines:j.payload?.lines??[]}));
 const accepted=b.tax_snapshot?.taxLifecycle;
 const deferred=accepted?.recognition==="final_payment"&&!sources.some(s=>s.label.startsWith("booking"))?
  {id:"deferred",label:"Accepted booking tax",displayMode:accepted.displayMode,lines:accepted.lines??[]}:null;
 const requiresTax=Boolean(b.tax_cents||accepted||sources.length);
 const action=(op:"request"|"approve"|"withdraw")=>submitRefundReview.bind(null,businessSlug,bookingId,op);
 return <main className="epic3-content refund-review-page">
 <Link href={evidence.invoice?`/app/${businessSlug}/invoices/${evidence.invoice.id}#reconciliation`:`/app/${businessSlug}/financials/reconciliation`}>Financial reconciliation</Link>
 <h1>Refund review · Booking #{b.booking_number}</h1>
 <p>Financial execution is disabled. Requests reserve funds for review.</p>
 {Number(latestAdjustment.data?.collected_overpayment_cents??0)>0&&<section className="workspace-panel" role="status"><h2>Setup amendment overpayment</h2><p>{formatCents(Number(latestAdjustment.data!.collected_overpayment_cents))} remains collected above the revised booking total. Review the original payment and tax allocations below before requesting any refund. No refund is issued automatically.</p></section>}
 {q.error&&<p role="alert">{q.error}</p>}{q.saved&&<p role="status">Review saved.</p>}
 <section className="workspace-panel"><h2>Financial reconciliation</h2>
 <FinancialEvidenceSummary gross={evidence.gross} refunded={evidence.refunded} net={evidence.net} currency={evidence.invoice?.currency??evidence.payments[0]?.currency??"USD"}/>
 {evidence.reconciled?<p>Payment evidence reconciled.</p>:<div role="alert"><strong>Refund requests blocked</strong><ul>{evidence.issues.map(i=><li key={i}>{i}</li>)}</ul></div>}
 </section>
 {evidence.payments.map(p=>{
  const reserved=evidence.refunds.filter(r=>r.payment_id===p.id&&["pending","requires_action"].includes(r.status)).reduce((n,r)=>n+r.amount_cents,0);
  const available=refundableCents(p.amount_cents,p.refunded_amount_cents,reserved);
  return <section className="workspace-panel" key={p.id}><h2>{p.payment_method_type??p.provider} · {p.status.replaceAll("_"," ")}</h2>
   <p>Captured {formatCents(p.amount_cents,p.currency)} · Refunded {formatCents(p.refunded_amount_cents,p.currency)} · Reserved {formatCents(reserved,p.currency)}</p>
   <p>Remaining refundable amount {formatCents(available,p.currency)}</p>
   {evidence.reconciled&&(!requiresTax||sources.length>0||deferred)&&p.provider==="stripe"&&p.provider_account_id&&p.provider_payment_intent_id&&["succeeded","partially_refunded"].includes(p.status)&&
    <RefundReviewForm paymentId={p.id} available={available} currency={p.currency} sources={sources} deferred={deferred} requiresTax={requiresTax} amendments={(intents.data??[]).filter(i=>i.payment_id===p.id)} action={async form=>{
      "use server";
      await submitRefundReview(businessSlug,bookingId,"request",form);
    }}/>}
   {requiresTax&&!sources.length&&!deferred&&<p role="alert">Original tax evidence is unavailable. Accounting review is required.</p>}
   {(intents.data??[]).filter(i=>i.payment_id===p.id).map(i=><p key={i.id}>Setup amendment refund awaiting review · {formatCents(i.allocation_cents)}</p>)}
   {evidence.refunds.filter(r=>r.payment_id===p.id).map(r=><p key={r.id}>Refund {formatCents(r.amount_cents,p.currency)} · {r.status.replaceAll("_"," ")} · {r.reason}</p>)}
  </section>;
 })}
 <RefundActivityHistory activity={activity} currency={evidence.invoice?.currency??evidence.payments[0]?.currency??"USD"} timezone={business.timezone||"America/Phoenix"}/>
 <section className="workspace-panel"><h2>Review requests</h2>
 {(requests.data??[]).map(r=><article key={r.id}><p>{formatCents(r.amount_cents)} · {r.status} · {r.reason}</p>

  {r.status!=="withdrawn"&&(["approve","withdraw"] as const).filter(op=>op!=="approve"||(r.status==="review"&&evidence.reconciled)).map(op=><form key={op} action={action(op)}>
   <input type="hidden" name="requestId" value={r.id}/><label><input type="checkbox" name="confirm" value="yes" required/> Confirm {op}</label>
   <button>{op==="approve"?"Approve for review":"Withdraw request"}</button>
  </form>)}
 </article>)}</section>
 </main>;
}
