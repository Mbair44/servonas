import {NextResponse} from "next/server";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeClient} from "@/lib/stripeConnect";
import {bookingIdPattern} from "@/lib/stripeCheckoutDiagnostics";
import {paymentDiagnostic,diagnosticMemberAllowed,diagnosticRecoveryAdvice} from "@/lib/bookingManage/paymentDiagnostics";

export const runtime="nodejs";
export const dynamic="force-dynamic";
function reply(body:unknown,status=200){
 return NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store, max-age=0","Pragma":"no-cache"}});
}
export async function POST(request:Request){
 const body=await request.json().catch(()=>null);
 if(!body||typeof body.businessSlug!=="string"||typeof body.bookingId!=="string"||
  !bookingIdPattern.test(body.bookingId)||Object.keys(body).some(k=>!["businessSlug","bookingId"].includes(k)))
  return reply({error:"Invalid request"},400);
 let context:Awaited<ReturnType<typeof requireWorkspace>>;
 try{context=await requireWorkspace(body.businessSlug,{suppressPlatformAdminAudit:true});}catch{return reply({error:"Unauthorized"},401);}
 if(!["owner","admin"].includes(context.role))return reply({error:"Forbidden"},403);
 const db=getSupabaseAdmin();if(!db)return reply({error:"Unavailable"},503);
 const business=context.business.id,bookingId=body.bookingId;
 const {data:membership,error:me}=await db.from("business_members").select("role")
  .eq("business_id",business).eq("user_id",context.user.id).maybeSingle();
 if(me||!diagnosticMemberAllowed(membership?.role))return reply({error:"Forbidden"},403);
 const {data:b,error:be}=await db.from("bookings")
  .select("id,business_id,job_id,total_cents,amount_paid_cents,refunded_cents,balance_due_cents,payment_reconciliation_status")
  .eq("business_id",business).eq("id",bookingId).maybeSingle();
 if(be||!b)return reply({error:"Booking unavailable"},404);
 const {data:c,error:ce}=await db.from("p0_booking_checkout_claims").select("id,session_id,amount_cents")
  .eq("business_id",business).eq("booking_id",bookingId).eq("status","active").maybeSingle();
 const {data:a,error:ae}=await db.from("business_payment_accounts").select("provider_account_id")
  .eq("business_id",business).eq("provider","stripe").maybeSingle();
 if(ce||ae||!c?.session_id||!a?.provider_account_id)return reply({error:"Active checkout unavailable"},409);
 // Audit before disclosing provider data. Failure denies access.
 const {error:auditError}=await db.from("booking_change_audit").insert({
  business_id:business,booking_id:bookingId,change_source:"staff",change_type:"payment_diagnostic_access",
  new_values:{actor_user_id:context.user.id,claim_id:c.id}
 });
 if(auditError)return reply({error:"Diagnostic audit unavailable"},503);
 try{
  const session=await stripeClient().checkout.sessions.retrieve(c.session_id,{expand:["payment_intent"]},{stripeAccount:a.provider_account_id});
  const diagnostic=paymentDiagnostic(session,{sessionId:c.session_id,businessId:business,bookingId,amount:Number(c.amount_cents)});
  const scope=b.job_id?`booking_id.eq.${bookingId},job_id.eq.${b.job_id}`:`booking_id.eq.${bookingId}`;
  const [ledger,ops,refunds]=await Promise.all([
   db.from("payments").select("id,status,amount_cents,refunded_amount_cents").eq("business_id",business).or(scope),
   db.from("booking_amendment_refund_intents").select("id").eq("business_id",business).eq("booking_id",bookingId)
    .in("status",["pending","processing","manual_review","unknown"]).limit(1),
   db.from("rental_deposit_checkout_attempts").select("id").eq("business_id",business).eq("booking_id",bookingId)
    .is("retired_at",null).limit(1)
  ]);
  const payments=ledger.data??[];
  const settled=payments.filter(p=>["succeeded","partially_refunded","refunded"].includes(p.status));
  const gross=settled.reduce((n,p)=>n+Number(p.amount_cents),0);
  const returned=settled.reduce((n,p)=>n+Number(p.refunded_amount_cents??0),0);
  const pending=payments.some(p=>["pending","processing","requires_action"].includes(p.status));
  const jobOps=b.job_id?await db.from("completed_job_payment_operations").select("id")
   .eq("business_id",business).eq("job_id",b.job_id).in("status",["ready","provider_pending","processing","requires_action","quarantined"]).limit(1):{data:[],error:null};
  const paymentRefunds=settled.length?await db.from("payment_refunds").select("id").eq("business_id",business)
   .in("payment_id",settled.map(p=>p.id)).eq("status","pending").limit(1):{data:[],error:null};
  if(ledger.error||ops.error||refunds.error||jobOps.error||paymentRefunds.error||pending||ops.data?.length||
   refunds.data?.length||jobOps.data?.length||paymentRefunds.data?.length||gross!==Number(b.amount_paid_cents??0)||
   returned!==Number(b.refunded_cents??0)||Number(b.total_cents)-gross+returned!==Number(b.balance_due_cents))
   diagnostic.checkoutUrl=null;
  if(b.payment_reconciliation_status!=="clear"||Number(b.balance_due_cents)!==Number(c.amount_cents))
   diagnostic.checkoutUrl=null;
  return reply({diagnostic:{...diagnostic,advice:diagnosticRecoveryAdvice(diagnostic.status,diagnostic.paymentStatus)}});
 }catch{return reply({error:"Stripe lookup failed"},502);}
}
