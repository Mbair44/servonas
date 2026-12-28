import Link from "next/link";
import {notFound} from "next/navigation";
import {requireFinancialWorkspace} from "@/lib/workspace";
import {canManageFinancials} from "@/lib/access";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {failureDescription} from "@/lib/paymentFailure/delivery";
import {WorkspaceNav} from "../../WorkspaceNav";

export default async function PaymentFailures({params,searchParams}:{
 params:Promise<{businessSlug:string}>;searchParams:Promise<{page?:string;view?:string}>
}){
 const {businessSlug}=await params,q=await searchParams;
 const {business}=await requireFinancialWorkspace(businessSlug);

 const db=getSupabaseAdmin();if(!db)throw Error("Financial data unavailable");
 const page=Math.max(0,Math.min(10000,Number.parseInt(q.page??"0",10)||0)),history=q.view==="history";
 let query=db.from("payment_failure_incidents").select("id,booking_id,job_id,attempt_id,verified_at,occurred_at,resolved_at")
  .eq("business_id",business.id).order("verified_at",{ascending:false}).range(page*50,page*50+49);
 if(!history)query=query.is("resolved_at",null);
 const {data:incidents,error}=await query;if(error)throw Error("Payment failures unavailable");
 const ids=[...new Set((incidents??[]).map(i=>i.booking_id))],attempts=(incidents??[]).map(i=>i.attempt_id);
 const [{data:bookings,error:be},{data:evidence,error:ee},{data:uncertain,error:ue},{data:summary,error:se}]=await Promise.all([
  ids.length?db.from("bookings").select("id,booking_number,balance_due_cents,customer_id").eq("business_id",business.id).in("id",ids):Promise.resolve({data:[],error:null}),
  attempts.length?db.from("automatic_payment_failure_evidence").select("attempt_id,decline_code,error_code,amount_cents").eq("business_id",business.id).in("attempt_id",attempts):Promise.resolve({data:[],error:null}),
  db.from("completed_job_payment_operations").select("id,job_id,payment_id,status,updated_at").eq("business_id",business.id)
   .in("status",["quarantined","provider_pending","ready"]).order("updated_at",{ascending:false}).limit(50),
  db.rpc("payment_failure_summary",{p_business:business.id})
 ]);
 if(be||ee||ue||se)throw Error("Payment evidence unavailable");
 const customerIds=[...new Set((bookings??[]).map(b=>b.customer_id).filter(Boolean))];
 const {data:customers,error:ce}=customerIds.length?await db.from("customers").select("id,first_name,last_name,company_name").eq("business_id",business.id).in("id",customerIds):{data:[],error:null};
 if(ce)throw Error("Customer evidence unavailable");
 const byCustomer=new Map((customers??[]).map(c=>[c.id,c]));
 const incidentIds=(incidents??[]).map(i=>i.id);
 const {data:deliveries,error:de}=incidentIds.length?await db.from("payment_failure_deliveries")
  .select("incident_id,channel,status,outcome").eq("business_id",business.id).in("incident_id",incidentIds):{data:[],error:null};
 if(de)throw Error("Notification evidence unavailable");
 const byIncident=new Map<string,string[]>();
 for(const d of deliveries??[])byIncident.set(d.incident_id,[...(byIncident.get(d.incident_id)??[]),`${d.channel}: ${d.status}${d.outcome?" · "+d.outcome.replaceAll("_"," "):""}`]);
 const byBooking=new Map((bookings??[]).map(b=>[b.id,b])),byAttempt=new Map((evidence??[]).map(e=>[e.attempt_id,e]));
 const visible=(incidents??[]).filter(i=>history||Number(byBooking.get(i.booking_id)?.balance_due_cents)>0);
 // Attempt history is independent of incident resolution. A recorded failure
 // without provider evidence remains a recorded attempt, not a confirmed decline.
 const {data:historical,error:historyError}=history?await db.from("payment_attempts")
  .select("id,invoice_id,payment_id,status,attempted_at,failure_code")
  .eq("business_id",business.id).eq("status","failed").order("attempted_at",{ascending:false})
  .range(page*50,page*50+49):{data:[],error:null};
 const historicalPaymentIds=[...new Set((historical??[]).map(a=>a.payment_id).filter((id):id is string=>Boolean(id)))];
 const {data:historicalPayments}=historicalPaymentIds.length?await db.from("payments")
  .select("id,amount_cents").eq("business_id",business.id).in("id",historicalPaymentIds):{data:[]};
 const historicalPaymentById=new Map((historicalPayments??[]).map(p=>[p.id,p]));
 const historicalInvoiceIds=[...new Set((historical??[]).map(a=>a.invoice_id))];
 const {data:historicalInvoices,error:invoiceError}=historicalInvoiceIds.length?await db.from("invoices")
  .select("id,job_id,balance_due_cents,status").eq("business_id",business.id).in("id",historicalInvoiceIds):{data:[],error:null};
 const historicalByInvoice=new Map((historicalInvoices??[]).map(i=>[i.id,i]));
 const operationPaymentIds=[...new Set((uncertain??[]).map(o=>o.payment_id))];
 const {data:operationPayments,error:operationPaymentError}=operationPaymentIds.length?await db.from("payments")
  .select("id,amount_cents").eq("business_id",business.id).in("id",operationPaymentIds):{data:[],error:null};
 const operationPaymentById=new Map((operationPayments??[]).map(p=>[p.id,p]));
 const recoveredCount=(incidents??[]).filter(i=>i.resolved_at!==null).length;
 const recoveredAttemptCount=(historical??[]).filter(a=>{const invoice=historicalByInvoice.get(a.invoice_id);return invoice?.status==="paid"&&invoice.balance_due_cents===0;}).length;
 const money=(v:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(v/100);
 const base=`/app/${businessSlug}/financials/payment-failures`;
 return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile}/>
 <section className="epic3-content invoice-directory-page"><header className="employee-page-header"><h1>Payment failures</h1>
 <p>Verified declines and payments requiring reconciliation.</p></header>
 <nav className="scheduled-payment-filters"><Link href={base}>Unresolved</Link><Link href={base+"?view=history"}>History</Link></nav>
 <p>{Number(summary?.bookings??0)} unresolved bookings · {money(Number(summary?.balanceCents??0))} currently collectible on verified unresolved incidents. Historical attempts and quarantined operations are listed separately.</p>
 {history&&<p>{recoveredCount} recovered verified incidents on this page · {recoveredAttemptCount} recorded failed attempts with paid invoices · {historical?.length??0} recorded failed attempts. These counts do not include uncertain operations.</p>}
 <section className="invoice-table receivables-table" aria-label="Payment failure incidents">
 {visible.map(i=>{const b=byBooking.get(i.booking_id),e=byAttempt.get(i.attempt_id),customer=byCustomer.get(b?.customer_id);
  return <article key={i.id}><strong>Booking #{b?.booking_number??i.booking_id.slice(0,8)}</strong>
   <p>{[customer?.first_name,customer?.last_name].filter(Boolean).join(" ")||customer?.company_name||"Customer"}</p>
   <p>{e?failureDescription({declineCode:e.decline_code??null,errorCode:e.error_code??null}):"Provider detail unavailable"}{e&&` · ${money(e.amount_cents)} recorded attempt`} · {money(Number(b?.balance_due_cents??0))} outstanding</p>
   <p>{i.resolved_at?"Resolved":"Unresolved"} · {new Date(i.occurred_at??i.verified_at).toISOString()}</p>
   {(byIncident.get(i.id)??[]).map((label,index)=><small key={index}>{label}</small>)}
   <Link href={`/app/${businessSlug}/jobs/${i.job_id}`}>Review booking and recovery options</Link></article>;
 })}
 {!visible.length&&(!history||!historical?.length)&&<p>No matching payment failures.</p>}
 {history&&(historyError||invoiceError)?<p>Attempt history is temporarily unavailable.</p>:history&&(historical??[]).filter(a=>!attempts.includes(a.id)).map(a=>{
  const invoice=historicalByInvoice.get(a.invoice_id);
  return <article key={a.id}><strong>{invoice?.status==="paid"&&invoice.balance_due_cents===0?"Recovered recorded failure":"Recorded failed attempt"}</strong>
   <p>{a.payment_id&&historicalPaymentById.has(a.payment_id)?money(historicalPaymentById.get(a.payment_id)!.amount_cents)+" · ":""}{String(a.attempted_at).slice(0,10)} · {a.failure_code?.replaceAll("_"," ")??"Provider reason unavailable"}</p>
   <p>{invoice?.status==="paid"&&invoice.balance_due_cents===0?"Invoice paid · no collection required":"Current collection status requires authoritative invoice and booking review."}</p>
   {invoice?.job_id&&<Link href={`/app/${businessSlug}/jobs/${invoice.job_id}`}>View job history</Link>}</article>;
 })}</section>
 <nav className="scheduled-payment-filters">{page>0&&<Link href={base+`?page=${page-1}&view=${history?"history":"active"}`}>Previous</Link>}
 {((history?historical?.length:incidents?.length)??0)===50&&<Link href={base+`?page=${page+1}&view=${history?"history":"active"}`}>Next</Link>}</nav>
 <h2>Uncertain or pending collection</h2><p>{uncertain?.length??0} protected operations. Their recorded attempt amounts are not confirmed collectible debt. Review provider and current balance evidence before any collection.</p>
 {operationPaymentError&&<p role="status">Operation amounts are temporarily unavailable.</p>}
 {(uncertain??[]).map(o=><p key={o.id}><Link href={`/app/${businessSlug}/jobs/${o.job_id}`}>Job {o.job_id.slice(0,8)}</Link>
  · {o.status.replaceAll("_"," ")} · {String(o.updated_at).slice(0,10)}
  {operationPaymentById.has(o.payment_id)&&` · recorded attempt ${money(operationPaymentById.get(o.payment_id)!.amount_cents)}`}
  · Verify provider outcome before any collection.</p>)}
 </section></main>;
}
