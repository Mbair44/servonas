import {MobileApiError,requireMobileWorkspace,type MobileAuthorizationContext} from "./mobileApi";
import {getSupabaseAdmin} from "./supabaseAdmin";
import {readAuthorizedRentalManifest} from "./rentalEquipmentManifestServer";
import {employeeOperationalPaymentState,mobileRentalDetailSchema,rentalReturnContextSchema} from "@servonas/shared";
import {nextAssignedOperationStatus} from "./mobileRentalDetail";

export async function requireMobileRentalOperation(context:MobileAuthorizationContext,businessId:string,operationId:string,jobId?:string,privilegedClient:typeof getSupabaseAdmin=getSupabaseAdmin){
 requireMobileWorkspace(context,businessId);
 const {data:allowed,error}=await context.supabase.rpc("is_active_assigned_rental_operation",{p_business_id:businessId,p_operation_id:operationId});
 if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Operation access is unavailable.",503,true);
 if(!allowed)throw new MobileApiError("NOT_FOUND","Operation unavailable.",404);
 let query=context.supabase.from("rental_operations").select("id,business_id,booking_id,job_id,operation_type,status,starts_at,ends_at,schedule_confirmed,customer_name,customer_phone,service_address,booking_number")
  .eq("business_id",businessId).eq("id",operationId);
 if(jobId)query=query.eq("job_id",jobId);
 const result=await query.maybeSingle();
 if(result.error)throw new MobileApiError("SERVICE_UNAVAILABLE","Operation is unavailable.",503,true);
 if(!result.data||result.data.status==="canceled"||!result.data.job_id)throw new MobileApiError("NOT_FOUND","Operation unavailable.",404);
 // The operation grant never authorizes a general job read.
 const db=privilegedClient();
 if(!db)throw new MobileApiError("SERVICE_UNAVAILABLE","Operation is unavailable.",503,true);
 const {data:job,error:jobError}=await db.from("jobs").select("id").eq("business_id",businessId).eq("id",result.data.job_id).eq("is_deleted",false).maybeSingle();
 if(jobError)throw new MobileApiError("SERVICE_UNAVAILABLE","Operation is unavailable.",503,true);
 if(!job)throw new MobileApiError("NOT_FOUND","Operation unavailable.",404);
 return result.data;
}

export async function readAssignedRentalOperation(context:MobileAuthorizationContext,businessId:string,operationId:string){
 const op=await requireMobileRentalOperation(context,businessId,operationId);
 const db=getSupabaseAdmin()!;
 const [booking,business,manifest]=await Promise.all([
  db.from("bookings").select("id,status,rental_starts_at,rental_ends_at").eq("business_id",businessId).eq("id",op.booking_id).eq("job_id",op.job_id).maybeSingle(),
  db.from("businesses").select("timezone").eq("id",businessId).maybeSingle(),
  readAuthorizedRentalManifest({businessId,jobId:op.job_id}),
 ]);
 if(booking.error||business.error||!booking.data)throw new MobileApiError("NOT_FOUND","Operation unavailable.",404);
 const rows=manifest?.status==="ready"?manifest.rows:[];
 const next=nextAssignedOperationStatus(op.status,op.schedule_confirmed===true);
 const payment=await context.supabase.rpc("technician_operational_payment_summary_v2",{p_job_id:op.job_id});
 const operationalPaymentState=employeeOperationalPaymentState(String(payment.data?.payment_state??"financial_state_unavailable"));
 const authorizedCollection=payment.data?.collection_authorized===true&&Number.isSafeInteger(payment.data.authorized_amount_cents)&&payment.data.authorized_amount_cents>0
   ? {amountCents:payment.data.authorized_amount_cents,methods:(Array.isArray(payment.data.permitted_methods)?payment.data.permitted_methods:[]).filter((m:unknown)=>m==="cash"||m==="check")} : undefined;
 const detail=mobileRentalDetailSchema.parse({operationalPaymentState,...(authorizedCollection?{authorizedCollection}:{}),id:booking.data.id,jobId:op.job_id,number:Number(op.booking_number),status:booking.data.status,timezone:business.data?.timezone??"UTC",
  startsAt:booking.data.rental_starts_at,endsAt:booking.data.rental_ends_at,legacyDate:null,
  customer:{name:op.customer_name||"Customer",phone:op.customer_phone??null},address:op.service_address??null,
  equipment:rows.map(r=>({name:r.name??r.catalogName??"Equipment",quantity:r.quantity})),accessories:[],packages:[],
  operations:[{type:op.operation_type,status:op.status,startsAt:op.starts_at,endsAt:op.ends_at,employees:["Assigned to you"],
   ...(next?{assignedAction:{operationId:op.id,nextStatus:next}}:{}),
   ...(manifest?.status==="ready"&&op.status!=="completed"?{assignedOperationId:op.id,checklist:rows.map(r=>{const progress=r[op.operation_type==="delivery"?"loading":"pickup"];return {key:r.key,name:r.name??r.catalogName??"Equipment",quantity:r.quantity,verified:progress?.quantity??null,damaged:progress?.damaged??0,notes:progress?.notes??""};})}:{})}],
 });
 let returnContext=null;
 if(op.operation_type==="pickup"){
  const {data,error}=await context.supabase.rpc("rental_return_context",{p_business:businessId,p_job:op.job_id});
  if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Return verification is unavailable.",503,true);
  if(data)returnContext=rentalReturnContextSchema.parse(data);
 }
 return {detail,returnContext};
}
