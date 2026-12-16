import {randomUUID} from "node:crypto";
import {notFound} from "next/navigation";
import Link from "next/link";
import {requireWorkspaceCapability} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {formatCents} from "@/lib/financial/priceBook";
import {refundableCents} from "@/lib/financial/refundReview";
import {submitRefundReview} from "../actions";

export default async function RefundReviewPage({params,searchParams}:{params:Promise<{businessSlug:string;bookingId:string}>;searchParams:Promise<{error?:string;saved?:string}>}){
 const {businessSlug,bookingId}=await params,q=await searchParams;
 const {business,role,isPlatformAdmin,supabase}=await requireWorkspaceCapability(businessSlug,"invoices");
 if(isPlatformAdmin||!["owner","admin"].includes(role)||!/^[0-9a-f-]{36}$/i.test(bookingId))notFound();
 const {data:b,error}=await supabase.from("bookings").select("id,job_id,booking_number,total_cents,amount_paid_cents,refunded_cents,balance_due_cents,tax_snapshot").eq("business_id",business.id).eq("id",bookingId).maybeSingle();
 if(error||!b)notFound();
 const fields="id,booking_id,job_id,provider,provider_account_id,provider_payment_intent_id,amount_cents,refunded_amount_cents,status,currency";
 const [direct,job,admin]=await Promise.all([
  supabase.from("payments").select(fields).eq("business_id",business.id).eq("booking_id",bookingId),
  b.job_id?supabase.from("payments").select(fields).eq("business_id",business.id).eq("job_id",b.job_id).is("booking_id",null):Promise.resolve({data:[],error:null}),
  Promise.resolve(getSupabaseAdmin()),
 ]);
 if(direct.error||job.error||!admin)throw Error("Refund evidence unavailable.");
 const payments=[...(direct.data??[]),...(job.data??[])],ids=payments.map(p=>p.id);
 const [refunds,requests,tax,intents]=await Promise.all([
  ids.length?supabase.from("payment_refunds").select("payment_id,amount_cents,status").eq("business_id",business.id).in("payment_id",ids):Promise.resolve({data:[],error:null}),
  ids.length?supabase.from("refund_review_requests").select("*").eq("business_id",business.id).in("payment_id",ids):Promise.resolve({data:[],error:null}),
  admin.from("stripe_tax_lifecycle_jobs").select("id,kind,status,payload").eq("business_id",business.id).eq("booking_id",bookingId).in("kind",["booking","amendment"]),
  supabase.from("booking_amendment_refund_intents").select("id,payment_id,allocation_cents,status").eq("business_id",business.id).eq("booking_id",bookingId).in("status",["pending","manual_review"]),
 ]);
 if(refunds.error||requests.error||tax.error||intents.error)throw Error("Refund evidence unavailable.");
 const requestIds=(requests.data??[]).map(r=>r.id);
 const events=requestIds.length?await supabase.from("refund_review_events").select("request_id,event,actor_id,created_at")
  .eq("business_id",business.id).in("request_id",requestIds).order("created_at"):{data:[],error:null};
 if(events.error)throw Error("Refund audit history unavailable.");
 const action=(op:"request"|"approve"|"withdraw")=>submitRefundReview.bind(null,businessSlug,bookingId,op);
 return <main className="epic3-content"><Link href={`/app/${businessSlug}/financials/reconciliation`}>Revenue reconciliation</Link>
 <h1>Refund review · Booking #{b.booking_number}</h1>
 <p>Requests and approvals only reserve funds for review. Financial execution is disabled.</p>
 <p>Total {formatCents(b.total_cents)} · Paid {formatCents(b.amount_paid_cents)} · Refunded {formatCents(b.refunded_cents)} · Balance {formatCents(b.balance_due_cents)}</p>
 {q.error&&<p role="alert">{q.error}</p>}{q.saved&&<p role="status">Review saved.</p>}
 {payments.map(p=>{
  const reserved=(refunds.data??[]).filter(r=>r.payment_id===p.id&&["pending","requires_action"].includes(r.status)).reduce((s,r)=>s+Number(r.amount_cents),0);
  const available=refundableCents(Number(p.amount_cents),Number(p.refunded_amount_cents??0),reserved);
  return <section className="workspace-panel" key={p.id}><h2>Payment {p.id}</h2>
   <p>{p.currency} · {p.status} · Captured {formatCents(p.amount_cents)} · Refunded {formatCents(p.refunded_amount_cents??0)} · Reserved {formatCents(reserved)} · Available {formatCents(available)}</p>
   {p.provider==="stripe"&&p.provider_account_id&&p.provider_payment_intent_id&&["succeeded","partially_refunded"].includes(p.status)&&available>0&&
   <form action={action("request")}>
    <input type="hidden" name="paymentId" value={p.id}/><input type="hidden" name="key" value={randomUUID()}/>
    <label>Refund amount in cents <input name="amountCents" type="number" min="1" max={available} step="1" required defaultValue={available}/></label>
    <label>Setup amendment <select name="amendmentId" defaultValue=""><option value="">None</option>
    {(intents.data??[]).filter(i=>i.payment_id===p.id).map(i=><option key={i.id} value={i.id}>{i.id} · {formatCents(i.allocation_cents)}</option>)}</select></label>
    <label>Original tax transaction <select name="taxJobId" defaultValue=""><option value="">{b.tax_snapshot?.taxLifecycle?.recognition==="final_payment"?"Use accepted booking tax evidence":"No tax transaction"}</option>
    {(tax.data??[]).map(j=><option key={j.id} value={j.id}>{j.kind} · {j.id} · {j.status}</option>)}</select></label>
    <details><summary>Original tax lines</summary>{b.tax_snapshot?.taxLifecycle&&<pre>{JSON.stringify(b.tax_snapshot.taxLifecycle,null,2)}</pre>}{(tax.data??[]).map(j=><pre key={j.id}>{JSON.stringify({id:j.id,lines:j.payload?.lines,displayMode:j.payload?.displayMode},null,2)}</pre>)}</details>
    <label>Tax allocation JSON (reference, amountCents, taxCents)<textarea name="lines" defaultValue="[]" required/></label>
    <label>Amount outside tax lines in cents <input name="nonTaxCents" type="number" min="0" step="1" required defaultValue="0"/></label>
    <label>Reason <textarea name="reason" minLength={3} maxLength={1000} required/></label>
    <label><input type="checkbox" name="confirm" value="yes" required/> Confirm this refund request</label>
    <button>Submit for review</button>
   </form>}
  </section>;
 })}
 <section className="workspace-panel"><h2>Review history</h2>
 {(requests.data??[]).map(r=><article key={r.id}><p>{formatCents(r.amount_cents)} · {r.status} · {r.reason}</p>
  <p>Requested by {r.requested_by}{r.approved_by&&` · Approved by ${r.approved_by}`}</p>
  <ul>{(events.data??[]).filter(e=>e.request_id===r.id).map((e,i)=><li key={i}>{e.created_at} · {e.event.replaceAll("_"," ")}{e.actor_id&&` · ${e.actor_id}`}</li>)}</ul>
  {r.status!=="withdrawn"&&(["approve","withdraw"] as const).filter(op=>op!=="approve"||r.status==="review").map(op=><form key={op} action={action(op)}>
   <input type="hidden" name="requestId" value={r.id}/><label><input type="checkbox" name="confirm" value="yes" required/> Confirm {op}</label><button>{op==="approve"?"Approve for review":"Withdraw request"}</button>
  </form>)}
 </article>)}</section>
 </main>;
}
