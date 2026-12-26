import {mobileUpcomingBookingsSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {mobileBusiness,requireOffice} from "@/lib/mobileReadModels";

export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId}=await params,context=await createMobileAuthorizationContext(request);
  requireOffice(requireMobileWorkspace(context,businessId));
  const business=await mobileBusiness(context,businessId);
  const {data,error}=await context.supabase.from("operational_bookings")
   .select("id,booking_number,status,rental_starts_at,job_id,customer_id")
   .eq("business_id",businessId).gte("rental_starts_at",new Date().toISOString())
   .in("status",["pending_payment","paid","confirmed"])
   .order("rental_starts_at").order("id").limit(101);
  if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Upcoming bookings are unavailable.",503,true);
  const rows=(data??[]) as unknown as {id:string;booking_number:number;status:string;rental_starts_at:string;job_id:string|null;customer_id:string|null}[];
  const ids=[...new Set(rows.slice(0,100).map(r=>r.customer_id).filter((id):id is string=>!!id))];
  const customers=ids.length?await context.supabase.from("customers").select("id,first_name,last_name,company_name").eq("business_id",businessId).in("id",ids):{data:[],error:null};
  if(customers.error)throw new MobileApiError("SERVICE_UNAVAILABLE","Upcoming bookings are unavailable.",503,true);
  const names=new Map((customers.data??[]).map((c:any)=>[c.id,c.company_name||[c.first_name,c.last_name].filter(Boolean).join(" ")||null]));
  return mobileSuccess(mobileUpcomingBookingsSchema.parse({timezone:business.timezone,truncated:rows.length>100,
   items:rows.slice(0,100).map(r=>({id:r.id,number:Number(r.booking_number),status:r.status,startsAt:r.rental_starts_at,customer:names.get(r.customer_id)??null,jobId:r.job_id}))}),requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
