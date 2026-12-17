import {electricalOperations,electricalPickupOperations} from "@/lib/electricalOperations";
import {loadMobileRentalManifest} from "@/lib/mobileRentalManifest";
import {mobileRentalSetupInstructions} from "@/lib/mobileRentalSetupInstructions";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import { jobDetailDataSchema } from "@servonas/shared";
import { createMobileAuthorizationContext, MobileApiError, newMobileRequestId, requireMobileJobAssignment, requireMobileWorkspace } from "@/lib/mobileApi";
import { handleMobileApiError, mobileError, mobileSuccess } from "@/lib/mobileApiResponse";
import { availableJobTransitions } from "@/lib/jobStatusTransitions";
export const dynamic="force-dynamic";
const relation=<T,>(v:T|T[]|null)=>Array.isArray(v)?v[0]??null:v;
export async function GET(request:Request,{params}:{params:Promise<{businessId:string;jobId:string}>}){const requestId=newMobileRequestId();try{const {businessId,jobId}=await params,context=await createMobileAuthorizationContext(request),workspace=requireMobileWorkspace(context,businessId),office=["owner","admin","manager"].includes(workspace.membershipRole);let assignment:{assignmentRole:"primary"|"helper"}|null=null;if(office&&context.techniciansByBusinessId.has(businessId)){try{assignment=await requireMobileJobAssignment(context,businessId,jobId);}catch(error){if(!(error instanceof MobileApiError&&error.code==="FORBIDDEN"))throw error;}}else if(!office){try{assignment=await requireMobileJobAssignment(context,businessId,jobId);}catch(error){if(error instanceof MobileApiError&&error.code==="FORBIDDEN")throw new MobileApiError("NOT_FOUND","Job not found.",404);throw error;}}
 const [{data:job,error},{data:notes,error:notesError}]=await Promise.all([
   context.supabase.from("jobs").select("id,business_id,job_number,title,description,status,priority,starts_at,ends_at,arrival_window_start,arrival_window_end,service_address,customers!jobs_customer_tenant_fk(id,first_name,last_name,company_name,phone),services!jobs_service_tenant_fk(id,name),service_locations!jobs_service_location_tenant_fk(street_address,city,state)").eq("id",jobId).eq("business_id",businessId).eq("is_deleted",false).maybeSingle(),
   context.supabase.from("job_notes").select("id,body,author_name,created_at").eq("business_id",businessId).eq("job_id",jobId).order("created_at",{ascending:false}).limit(100),
 ]);if(error||notesError)throw new MobileApiError("SERVICE_UNAVAILABLE","Job data is temporarily unavailable.",503,true);if(!job)throw new MobileApiError("NOT_FOUND","Job not found.",404);const customer:any=relation(job.customers),service:any=relation(job.services),location:any=relation(job.service_locations),role=assignment?.assignmentRole??null,allowedActions=assignment?["add_note"]:[];
 const {data:paymentSummary}=await context.supabase.rpc("technician_operational_payment_summary_v2",{p_job_id:jobId});
 const rawPayment=paymentSummary&&typeof paymentSummary==="object"?paymentSummary as Record<string,unknown>:{};
 const payment={state:["no_payment_required","fully_paid","outstanding_balance","payment_required_before_delivery","office_attention_required","financial_state_unavailable"].includes(String(rawPayment.payment_state))?String(rawPayment.payment_state):"financial_state_unavailable",collectionAuthorized:rawPayment.collection_authorized===true,authorizedAmountCents:typeof rawPayment.authorized_amount_cents==="number"&&rawPayment.authorized_amount_cents>0?rawPayment.authorized_amount_cents:0,permittedMethods:Array.isArray(rawPayment.permitted_methods)?rawPayment.permitted_methods.filter((method):method is "cash"|"check"=>method==="cash"||method==="check"):[],partialPaymentsAllowed:rawPayment.partial_payments_allowed===true,minimumPartialPaymentCents:typeof rawPayment.minimum_partial_payment_cents==="number"&&rawPayment.minimum_partial_payment_cents>0?rawPayment.minimum_partial_payment_cents:0} as const;
 let electrical:string[]|undefined,electricalPickup:string[]|undefined;
 const query=new URL(request.url).searchParams;
 if(query.get("electrical")==="1"&&query.get("manifest")!=="1"){
  const db=getSupabaseAdmin();
  const result=db?await db.from("bookings").select("electrical_snapshot").eq("business_id",businessId).eq("job_id",jobId).maybeSingle():null;
  electrical=electricalOperations(result?.data?.electrical_snapshot);
  electricalPickup=electricalPickupOperations(result?.data?.electrical_snapshot);
 }
 const rentalManifest=query.get("manifest")==="1"?await loadMobileRentalManifest(businessId,jobId):undefined;
 const setupDb=getSupabaseAdmin();
 const {data:setupBooking,error:setupBookingError}=setupDb?await setupDb.from("bookings").select("id,tax_snapshot").eq("business_id",businessId).eq("job_id",jobId).maybeSingle():{data:null,error:null};
 if(setupBookingError)throw new MobileApiError("SERVICE_UNAVAILABLE","Rental setup instructions are temporarily unavailable.",503,true);
 const {data:setupItems,error:setupItemsError}=setupBooking&&setupDb?await setupDb.from("booking_items").select("inventory_item_id,item_name_snapshot,inventory_items(name)").eq("business_id",businessId).eq("booking_id",setupBooking.id):{data:[],error:null};
 if(setupItemsError)throw new MobileApiError("SERVICE_UNAVAILABLE","Rental setup instructions are temporarily unavailable.",503,true);
 const rentalSetup=setupBooking?mobileRentalSetupInstructions(setupBooking.tax_snapshot,(setupItems??[]) as Array<{inventory_item_id:string;item_name_snapshot:string|null;inventory_items:{name:string}|{name:string}[]|null}>):null;
 const data=jobDetailDataSchema.parse({...(rentalSetup?{rentalSetup}:{}),...(rentalManifest!==undefined?{rentalManifest}:{}),...(electrical?{electrical,electricalPickup}:{}),workspace,job:{id:job.id,businessId:job.business_id,jobNumber:Number(job.job_number),title:job.title,description:job.description,status:job.status,priority:job.priority,startsAt:job.starts_at,endsAt:job.ends_at,arrivalWindowStart:job.arrival_window_start,arrivalWindowEnd:job.arrival_window_end,customer:customer?{id:customer.id,displayName:customer.company_name||[customer.first_name,customer.last_name].filter(Boolean).join(" "),phone:customer.phone}:null,service:service?{id:service.id,name:service.name}:null,serviceAddress:job.service_address||[location?.street_address,location?.city,location?.state].filter(Boolean).join(", ")||null},assignment:{role,allowedActions},payment,permittedStatusTransitions:office?availableJobTransitions(job.status):[],notes:(notes??[]).map(note=>({id:note.id,body:note.body,authorName:note.author_name||"Technician",createdAt:note.created_at}))});return mobileSuccess(data,requestId);
}catch(error){return handleMobileApiError(error,requestId);}}
const unsupported=()=>mobileError(new MobileApiError("NOT_FOUND","This method is not supported.",405),newMobileRequestId(),{headers:{allow:"GET"}});export const POST=unsupported;export const PUT=unsupported;export const PATCH=unsupported;export const DELETE=unsupported;
