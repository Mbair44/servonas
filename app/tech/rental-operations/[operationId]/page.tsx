import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect, notFound } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { RentalEquipmentManifestSection } from "@/components/RentalEquipmentManifestSection";
import { readAuthorizedRentalManifest } from "@/lib/rentalEquipmentManifestServer";
import { formatRentalOperationDateTime } from "@/lib/rentalOperationDateTime";
import { normalizeOperationalPaymentSummary } from "@/lib/financial/operationalPaymentSummary";
import TechnicianPaymentForm from "@/components/TechnicianPaymentForm";

import { recordRentalOperationPayment, saveRentalOperationManifest, transitionRentalOperation } from "../../rental-actions";

const next: Record<string,{status:string;label:string}> = {
  scheduled:{status:"dispatched",label:"Dispatch operation"},
  dispatched:{status:"en_route",label:"Start travel"},
  en_route:{status:"arrived",label:"Mark arrived"},
  arrived:{status:"in_progress",label:"Start operation"},
  in_progress:{status:"completed",label:"Complete operation"},
};

export default async function RentalOperationPage({params,searchParams}:{params:Promise<{operationId:string}>;searchParams:Promise<{error?:string;success?:string}>}){
  const {operationId}=await params,query=await searchParams,supabase=await createSupabaseServerClient(),{data:{user}}=await supabase.auth.getUser();
  if(!user)redirect(`/login?next=${encodeURIComponent(`/tech/rental-operations/${operationId}`)}`);
  const {data:operation,error:operationError}=await supabase.from("rental_operations").select("id,business_id,booking_id,job_id,operation_type,status,starts_at,ends_at,booking_number,customer_name,customer_phone,service_address,equipment_summary").eq("id",operationId).maybeSingle();
  if (operationError) {
    console.error("Technician rental operation lookup failed", { code: operationError.code, operationId, userId: user.id });
    redirect("/tech?error=Rental+operation+could+not+be+loaded");
  }
  if(!operation)notFound();
  const {data:business}=await supabase.from("businesses").select("timezone").eq("id",operation.business_id).maybeSingle();
  const {data:events}=await supabase.from("rental_operation_events").select("id,from_status,to_status,occurred_at,actor_name,actor_employee_id").eq("business_id",operation.business_id).eq("operation_id",operationId).order("occurred_at",{ascending:false});
  const actorIds=[...new Set((events??[]).map(event=>event.actor_employee_id).filter(Boolean))];
  const {data:actors}=actorIds.length?await supabase.from("employees").select("id,preferred_name").eq("business_id",operation.business_id).in("id",actorIds):{data:[]};
  const actorById=new Map((actors??[]).map(actor=>[actor.id,actor.preferred_name]));
  const action=next[operation.status];
  const businessTimezone=business?.timezone;
  const manifest=operation.job_id?await readAuthorizedRentalManifest({businessId:operation.business_id,jobId:operation.job_id}):null;
  const payment=operation.job_id?normalizeOperationalPaymentSummary((await supabase.rpc("technician_operational_payment_summary_v2",{p_job_id:operation.job_id})).data):normalizeOperationalPaymentSummary(null);
  const {data:operationAssignment}=await supabase.from("rental_operation_assignments").select("id,assignment_role,technician_profiles!inner(member_user_id)").eq("business_id",operation.business_id).eq("operation_id",operationId).eq("is_active",true).eq("assignment_role","primary").eq("technician_profiles.member_user_id",user.id).limit(1).maybeSingle();
  const canCollect=operation.operation_type==="delivery"&&Boolean(operationAssignment)&&Boolean(operation.job_id)&&payment.collectionAuthorized&&Boolean(payment.authorizedAmountCents&&payment.authorizedAmountCents>0);
  const paymentLabel={no_payment_required:"No payment required",fully_paid:"Payment confirmed",outstanding_balance:"Outstanding balance",payment_required_before_delivery:"Payment required before delivery",office_attention_required:"Office attention required",financial_state_unavailable:"Unable to verify payment — Contact office"} as const;
  const collectionControl=canCollect&&operation.job_id&&payment.authorizedAmountCents?<TechnicianPaymentForm action={recordRentalOperationPayment.bind(null,operationId)} balance={(payment.authorizedAmountCents/100).toFixed(2)}/>:null;
  return <main className="tech-shell"><header className="tech-detail-header"><Link href="/tech">← Technician home</Link><div className="tech-header-actions"><Link href="/app">Main app</Link><span className={`job-status ${operation.status}`}>{operation.status.replaceAll("_"," ")}</span></div></header>{query.error&&<div className="workspace-notice error">{query.error}</div>}{query.success&&<div className="workspace-notice success">{query.success}</div>}<section className="tech-hero"><small>Rental #{operation.booking_number??"—"}</small><h1>{operation.operation_type==="delivery"?"Delivery":"Pickup"}</h1><p>{operation.customer_name||"Customer"}</p>{action?<form action={transitionRentalOperation.bind(null,operationId)}><input type="hidden" name="status" value={action.status}/><input type="hidden" name="requestId" value={randomUUID()}/><button className="sv-button sv-full">{action.label}</button></form>:<p className="tech-status-help">Operation {operation.status.replaceAll("_"," ")}.</p>}</section><section className="tech-section"><h2>Schedule</h2><p>Delivery and pickup each have their own schedule and status controls. Completing the parent job does not advance this operation.</p><p>{formatRentalOperationDateTime(operation.starts_at,businessTimezone)||"Not scheduled"}</p><h2>Customer</h2><p>{operation.customer_name||"Customer"}</p>{operation.customer_phone&&<a className="sv-button sv-secondary" href={`tel:${operation.customer_phone}`}>Call customer</a>}<h2>Address</h2><p>{operation.service_address||"No address recorded"}</p>{operation.service_address&&<a className="sv-button sv-secondary" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(operation.service_address)}`}>Open navigation</a>}<h2>Equipment</h2><p>{operation.equipment_summary||"See booking details"}</p></section><section className="tech-section"><h2>Payment status</h2><p>{paymentLabel[payment.paymentState]}</p>{payment.collectionAuthorized&&payment.authorizedAmountCents?<p>Cash/check collection is authorized for {(payment.authorizedAmountCents/100).toFixed(2)}. Record collection here.</p>:null}{collectionControl}</section>{manifest&&<RentalEquipmentManifestSection manifest={manifest} action={operation.status==="canceled"||operation.status==="completed"?undefined:operation.job_id?saveRentalOperationManifest.bind(null,operationId):undefined} timeZone={businessTimezone??"UTC"}/>}<section className="tech-section"><h2>Activity</h2>{(events??[]).map(event=><p key={event.id}>{event.from_status||"created"} → {event.to_status} · {actorById.get(event.actor_employee_id)||event.actor_name||"Team member"} · {formatRentalOperationDateTime(event.occurred_at,businessTimezone)||"Time unavailable"}</p>)}</section></main>;
}
