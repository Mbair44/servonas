import {mobileRentalDetailSchema,type MobileRentalDetail,type Workspace} from "@servonas/shared";
import {MobileApiError,requireMobileJobAssignment,requireMobileWorkspace,type MobileAuthorizationContext} from "./mobileApi";
import {getSupabaseAdmin} from "./supabaseAdmin";
import {projectMobileRentalDetail} from "./bookingPush/mobileRentalDetail";
import {bookingPayment} from "./mobileBookingList";
import {readAuthorizedRentalManifest} from "./rentalEquipmentManifestServer";
import {bookingBlowerInstructions} from "./bookingBlowerInstructions";

export function rentalDetailFinancial(workspace:Pick<Workspace,"membershipRole"|"availableCapabilities">,assigned:boolean){
  return !assigned&&["owner","admin"].includes(workspace.membershipRole)&&workspace.availableCapabilities.includes("financial_dashboard");
}
const missing=()=>new MobileApiError("NOT_FOUND","Booking unavailable or access has changed.",404);
const unavailable=()=>new MobileApiError("SERVICE_UNAVAILABLE","Booking details are temporarily unavailable.",503,true);
const one=(v:any)=>Array.isArray(v)?v[0]??null:v??null;
const text=(v:unknown)=>typeof v==="string"&&v.trim()?v.trim():null;
const cents=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:null;
export function nextAssignedOperationStatus(status:string,scheduleConfirmed:boolean){
  if(!scheduleConfirmed)return null;
  const next:Record<string,"dispatched"|"en_route"|"arrived"|"in_progress"|"completed"|undefined>={scheduled:"dispatched",dispatched:"en_route",en_route:"arrived",arrived:"in_progress",in_progress:"completed"};
  return next[status]??null;
}

export async function readMobileRentalDetail(context:MobileAuthorizationContext,businessId:string,kind:"booking"|"job",id:string,assignedRequested=false,privilegedClient:typeof getSupabaseAdmin=getSupabaseAdmin,manifestReader:typeof readAuthorizedRentalManifest=readAuthorizedRentalManifest):Promise<MobileRentalDetail|null>{
  const workspace=requireMobileWorkspace(context,businessId);
  const assigned=assignedRequested||!["owner","admin","manager"].includes(workspace.membershipRole);
  if(assigned&&kind!=="job")throw missing();
  let technicianId:string|null=null;
  if(assigned){
    try{technicianId=(await requireMobileJobAssignment(context,businessId,id)).technicianId;}
    catch(error){if(error instanceof MobileApiError&&error.code==="FORBIDDEN")throw missing();throw error;}
  }
  if(kind==="job"){
    const job=await context.supabase.from("jobs").select("id").eq("business_id",businessId).eq("id",id).eq("is_deleted",false).maybeSingle();
    if(job.error)throw unavailable();if(!job.data)throw missing();
  }
  const financial=rentalDetailFinancial(workspace,assigned),db=assigned?privilegedClient():context.supabase;
  if(!db)throw unavailable();
  // Privileged reads occur only after the active workspace and, for field staff,
  // the active job assignment have been verified. Every root read is tenant scoped.
  const fields="id,booking_number,status,job_id,customer_id,rental_starts_at,rental_ends_at,delivery_address,delivery_city,delivery_state,delivery_zip"+
    (!assigned?",notes":"")+(financial?",total_cents,amount_paid_cents,balance_due_cents":"");
  const result=await db.from("bookings").select(fields).eq("business_id",businessId).eq(kind==="booking"?"id":"job_id",id).maybeSingle();
  if(result.error)throw unavailable();
  const booking=result.data as any;
  if(!booking){if(kind==="job")return null;throw missing();}
  // booking_items has platform-admin-only RLS. Resolve it through the privileged
  // client only after the workspace, assignment and tenant-scoped booking checks.
  const itemDb=assigned?db:privilegedClient();
  if(!itemDb)throw unavailable();
  const addonQuery=assigned?db.from("job_addons").select("name_snapshot,quantity,job_addon_catalog!inner(is_power_generator)")
    .eq("business_id",businessId).eq("booking_id",booking.id).eq("job_addon_catalog.business_id",businessId).eq("job_addon_catalog.is_power_generator",true):
    db.from("job_addons").select("name_snapshot,quantity").eq("business_id",businessId).eq("booking_id",booking.id);
  const [customer,items,bundle,operations,business,addons,banners]=await Promise.all([
    booking.customer_id?db.from("customers").select("first_name,last_name,company_name,phone"+(!assigned?",email":"")).eq("business_id",businessId).eq("id",booking.customer_id).maybeSingle():Promise.resolve({data:null,error:null}),
    itemDb.from("booking_items").select("inventory_item_id,quantity,rental_date,item_name_snapshot,inventory_items(name,business_id,power_outlets_required)").eq("booking_id",booking.id),
    db.from("booking_bundle_selections").select("bundle_snapshot,selection_snapshot").eq("business_id",businessId).eq("booking_id",booking.id).maybeSingle(),
    db.from("rental_operations").select("id,operation_type,status,starts_at,ends_at,schedule_confirmed,assignments:rental_operation_assignments!rental_operation_assignments_tenant_fk(technician_id,is_active,technician:technician_profiles!rental_operation_assignments_technician_fk(display_name))").eq("business_id",businessId).eq("booking_id",booking.id).eq("assignments.business_id",businessId).eq("assignments.is_active",true),
    db.from("businesses").select("timezone").eq("id",businessId).maybeSingle(),
    addonQuery,
    db.from("booking_themed_banner_reservations").select("name_snapshot,quantity").eq("business_id",businessId).eq("booking_id",booking.id),
  ]);
  if([customer,items,bundle,operations,business,addons,banners].some(r=>r.error))throw unavailable();
  const itemIds=[...new Set((items.data??[]).map((i:any)=>i.inventory_item_id).filter(Boolean))] as string[];
  const profiles=itemIds.length?await itemDb.from("rental_power_profiles").select("inventory_item_id,state,devices")
    .eq("business_id",businessId).in("inventory_item_id",itemIds):{data:[],error:null};
  if(profiles.error)throw unavailable();
  const blowerRequirements=bookingBlowerInstructions((items.data??[]) as any[],(profiles.data??[]) as any[],businessId);
  const c=customer.data as any;
  const manifest=assigned?await manifestReader({businessId,jobId:id}):null;
  const base=projectMobileRentalDetail({id:booking.id,businessId,booking,financial:false,customer:c,items:(items.data??[]) as any[],bundle:bundle.data,timezone:business.data?.timezone??null});
  const lines=(rows:any[])=>rows.flatMap(row=>text(row.name_snapshot)&&Number.isSafeInteger(row.quantity)&&row.quantity>0?[{name:row.name_snapshot,quantity:row.quantity}]:[]);
  const ops=(operations.data??[]).flatMap((op:any)=>{
    const active=(op.assignments??[]).filter((a:any)=>a.is_active);
    if(assigned&&!active.some((a:any)=>a.technician_id===technicianId))return [];
    const next=assigned?nextAssignedOperationStatus(op.status,op.schedule_confirmed===true):null;
    const phase=op.operation_type==="delivery"?"loading":"pickup";
    const checklist=assigned&&manifest?.status==="ready"&&!["completed","canceled"].includes(op.status)?manifest.rows.map(row=>({key:row.key,name:row.name??row.catalogName??"Equipment",quantity:row.quantity,verified:row[phase]?.quantity??null,damaged:row[phase]?.damaged??0,notes:row[phase]?.notes??""})):undefined;
    return [{type:op.operation_type,status:op.status,scheduleConfirmed:op.schedule_confirmed===true,startsAt:op.starts_at??null,endsAt:op.ends_at??null,...(checklist?{checklist}:{}) ,
      ...(assigned&&op.id&&!["completed","canceled"].includes(op.status)?{assignedOperationId:op.id}:{}),
      ...(next&&op.id?{assignedAction:{operationId:op.id,nextStatus:next}}:{}),
      employees:active.filter((a:any)=>!assigned||a.technician_id===technicianId).map((a:any)=>text(one(a.technician)?.display_name)).filter(Boolean)}];
  });
  return mobileRentalDetailSchema.parse({id:booking.id,jobId:booking.job_id??null,number:Number(booking.booking_number),status:booking.status,timezone:base.timezone,
    startsAt:booking.rental_starts_at??null,endsAt:booking.rental_ends_at??null,legacyDate:(items.data??[]).map((i:any)=>i.rental_date).filter(Boolean).sort()[0]??null,
    customer:{name:c?base.customerName.replace(/[,\s]+$/g,"").trim()||"Customer":"Customer",phone:text(c?.phone),...(!assigned?{email:text(c?.email)}:{})},address:base.deliveryAddress,
    ...(!assigned?{notes:text(booking.notes)}:{}),equipment:base.items,packages:base.packages,accessories:[...lines(addons.data??[]),...lines(banners.data??[])],blowerRequirements,operations:ops,
    ...(financial?{financial:{totalCents:cents(booking.total_cents),paidCents:cents(booking.amount_paid_cents),balanceCents:cents(booking.balance_due_cents),status:bookingPayment(booking)}}:{})});
}
