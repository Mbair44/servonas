import {dashboardPreferenceWriteSchema,dashboardPreferenceSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {requireOffice} from "@/lib/mobileReadModels";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";

export const dynamic="force-dynamic";
type Params={params:Promise<{businessId:string}>};
async function execute(request:Request,{params}:Params,write:boolean){
 const requestId=newMobileRequestId();
 try{
  const {businessId}=await params, context=await createMobileAuthorizationContext(request);
  requireOffice(requireMobileWorkspace(context,businessId));
  let args:Record<string,unknown>={p_business_id:businessId};
  if(write){
   const parsed=dashboardPreferenceWriteSchema.safeParse(await request.json().catch(()=>null));
   if(!parsed.success)throw new MobileApiError("VALIDATION_FAILED","Invalid dashboard preferences.",400);
   args={...args,p_layout:parsed.data.layout,p_expected_revision:parsed.data.expectedRevision};
  }
  const {data,error}=await context.supabase.rpc(write?"save_mobile_dashboard_preferences":"get_mobile_dashboard_preferences",args);
  if(error){
   if(error.code==="42501")throw new MobileApiError("FORBIDDEN","Dashboard access is unavailable.",403);
   if(error.code==="22023")throw new MobileApiError("VALIDATION_FAILED","Invalid dashboard preferences.",400);
   throw new MobileApiError("SERVICE_UNAVAILABLE","Dashboard preferences are unavailable.",503,true);
  }
  const result=dashboardPreferenceSchema.safeParse(data);
  if(!result.success)throw new MobileApiError("SERVICE_UNAVAILABLE","Dashboard preferences are unavailable.",503,true);
  return mobileSuccess(result.data,requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
export const GET=(request:Request,params:Params)=>execute(request,params,false);
export const PUT=(request:Request,params:Params)=>execute(request,params,true);
