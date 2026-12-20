import Link from "next/link";
import {notFound} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";
import {canManageFinancials} from "@/lib/access";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeClient} from "@/lib/stripeConnect";
import {loadFeeCycle,loadTransactionEvidence,loadPlatformAdjustments,type PaymentReference} from "@/lib/pricing/paymentTransparencyServer";
import {money} from "@/lib/pricing/paymentTransparency";
import {FeeCyclePanel,TransactionFeePanel} from "@/components/PaymentFeeDetails";
import {PaymentFeeDisclosure} from "@/components/PaymentFeeDisclosure";
export const dynamic="force-dynamic";
export default async function Fees({params,searchParams}:{params:Promise<{businessSlug:string}>;searchParams:Promise<Record<string,string|undefined>>}){
 const {businessSlug}=await params;
 const {business,role}=await requireWorkspace(businessSlug);
 if(!canManageFinancials(role))notFound();
 const db=getSupabaseAdmin();if(!db)throw new Error("Financial information is unavailable.");
 const [cycle,records,mapping]=await Promise.all([
  loadFeeCycle(db,business.id),
  db.from("payments").select("id,provider,provider_account_id,provider_charge_id,payment_method_type,amount_cents,currency,status,created_at").eq("business_id",business.id).order("created_at",{ascending:false}).limit(25),
  db.from("business_payment_accounts").select("provider_account_id").eq("business_id",business.id).eq("provider","stripe").maybeSingle(),
 ]);
 const payments=(records.data??[]) as PaymentReference[];
 const query=await searchParams;
 const selected=payments.find(p=>p.id===query.payment);
 let evidence:Awaited<ReturnType<typeof loadTransactionEvidence>>|null=null;
 if(selected){
  try{evidence=await loadTransactionEvidence(selected,business.id,mapping.error?null:mapping.data?.provider_account_id??null,stripeClient());}
  catch{evidence={kind:selected.provider==="offline"?"offline":"unavailable"};}
 }
 const adjustments=evidence?.kind==="stripe"&&selected?.provider_charge_id
  ?await loadPlatformAdjustments(db,business.id,selected.provider_charge_id).catch(()=>null):null;
 const base=`/app/${encodeURIComponent(businessSlug)}/setup/payments`;
 return <main className="payment-setup-shell">
  <Link href={base}>← Back to payment setup</Link>
  <FeeCyclePanel cycle={cycle} timezone={business.timezone||"UTC"}/>
  {evidence?.kind==="stripe"&&<TransactionFeePanel detail={evidence.details} feePayer={evidence.feePayer} adjustments={adjustments}/>}
  {evidence?.kind==="offline"&&<section className="payment-setup-card"><h2>Manual payment</h2><p>No Servonas transaction fee applies to this offline payment.</p></section>}
  {evidence?.kind==="unavailable"&&<section className="payment-setup-card"><p>Authoritative fee details are unavailable for this payment.</p></section>}
  <section className="payment-setup-card"><h2>Recent payments</h2>
   {records.error?<p>Payments could not be loaded.</p>:!payments.length?<p>No recent payments.</p>:
   <ul className="fee-transaction-list">{payments.map(p=><li key={p.id}><Link href={`${base}/fees?payment=${encodeURIComponent(p.id)}`}>
    {money(Number(p.amount_cents),p.currency)} · {p.payment_method_type??p.provider} · {p.status}
   </Link></li>)}</ul>}
  </section>
  <section className="payment-setup-card"><PaymentFeeDisclosure/></section>
 </main>;
}
