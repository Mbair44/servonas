import {getSupabaseAdmin} from "@/lib/supabaseAdmin";

/** Render only after the caller has resolved current financial authority. */
export async function JobFinancialHistory({businessId,jobId}:{businessId:string;jobId:string}){
 const db=getSupabaseAdmin();
 if(!db)return <p>Payment history is temporarily unavailable.</p>;
 const {data:invoices,error:ie}=await db.from("invoices").select("id").eq("business_id",businessId).eq("job_id",jobId).eq("is_deleted",false);
 const {data:bookings,error:be}=await db.from("bookings").select("id").eq("business_id",businessId).eq("job_id",jobId);
 if(ie||be)return <p>Payment history is temporarily unavailable.</p>;
 const invoiceIds=(invoices??[]).map(i=>i.id),bookingIds=(bookings??[]).map(b=>b.id);
 const [attempts,invoicePayments,bookingPayments,jobPayments]=await Promise.all([
  invoiceIds.length?db.from("payment_attempts").select("id,payment_id,status,attempted_at,failure_code").eq("business_id",businessId).in("invoice_id",invoiceIds).order("attempted_at",{ascending:false}):Promise.resolve({data:[],error:null}),
  invoiceIds.length?db.from("payments").select("id,amount_cents,status,created_at").eq("business_id",businessId).in("invoice_id",invoiceIds):Promise.resolve({data:[],error:null}),
  bookingIds.length?db.from("payments").select("id,amount_cents,status,created_at").eq("business_id",businessId).in("booking_id",bookingIds):Promise.resolve({data:[],error:null}),
  db.from("payments").select("id,amount_cents,status,created_at").eq("business_id",businessId).eq("job_id",jobId)
 ]);
 if([attempts,invoicePayments,bookingPayments,jobPayments].some(r=>r.error))return <p>Payment history is temporarily unavailable.</p>;
 const payments=[...new Map([...(invoicePayments.data??[]),...(bookingPayments.data??[]),...(jobPayments.data??[])].map(p=>[p.id,p])).values()];
 const money=(c:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(c/100);
 return <section className="workspace-panel"><h2>Payment history</h2>
 {payments.map(p=><p key={p.id}>{money(p.amount_cents)} · {p.status} · {String(p.created_at).slice(0,10)}</p>)}
 <h3>Payment attempts</h3>
 {(attempts.data??[]).map(a=>{const payment=payments.find(p=>p.id===a.payment_id);return <p key={a.id}>
  {payment?money(payment.amount_cents)+" · ":""}{a.status} · {String(a.attempted_at).slice(0,10)}
  {a.failure_code&&" · "+a.failure_code.replaceAll("_"," ")}</p>;})}
 {!payments.length&&!attempts.data?.length&&<p>No payment or attempt records are available.</p>}
 </section>;
}
