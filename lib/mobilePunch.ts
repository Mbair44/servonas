import {createMobileAuthorizationContext,MobileApiError,requireMobileWorkspace} from "@/lib/mobileApi";
import {mobilePunchRequestSchema} from "@servonas/shared";


export async function recordMobilePunch(request:Request,businessId:string,kind:"in"|"out") {
  const context=await createMobileAuthorizationContext(request);
  requireMobileWorkspace(context,businessId);
  const parsed=mobilePunchRequestSchema.safeParse(await request.json().catch(()=>null));
  if(!parsed.success)throw new MobileApiError("VALIDATION_FAILED","A valid request ID and current location are required when location capture is enabled.",400);
  const {data:employee}=await context.supabase.from("employees").select("id,is_active")
    .eq("business_id",businessId).eq("auth_user_id",context.user.id).maybeSingle();
  if(!employee?.is_active)throw new MobileApiError("FORBIDDEN","An active employee record is required.",403);
  const {data,error}=await context.supabase.rpc("timekeeping_punch_with_location",{
    p_business_id:businessId,p_occurred_at:new Date().toISOString(),
    p_client_request_id:parsed.data.requestId,p_kind:kind,p_source:"mobile",
    p_location:parsed.data.location??null,
  });
  if(error) {
    if(error.code==="42501")throw new MobileApiError("FORBIDDEN","Timekeeping is unavailable for this employee.",403);
    if(error.code==="22023")throw new MobileApiError("PRECONDITION_FAILED","A current location is required. Check location access and retry.",412);
    if(error.code==="23505")throw new MobileApiError("CONFLICT","An open shift already exists. Refresh your clock status.",409);
    if(error.code==="P0002")throw new MobileApiError("PRECONDITION_FAILED","No open shift exists. Refresh your clock status.",412);
    if(error.code==="23514")throw new MobileApiError("PRECONDITION_FAILED","End the active break before clocking out.",412);
    throw new MobileApiError("SERVICE_UNAVAILABLE","The punch could not be recorded. Retry with the same request.",503,true);
  }
  return {shiftId:data as string,clockedIn:kind==="in"};
}
