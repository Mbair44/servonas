import {mobileServiceJobPreviewDataSchema,mobileServiceJobPreviewRequestSchema} from "@servonas/shared";
import {canManageCustomers} from "@/lib/access";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileError,mobileSuccess} from "@/lib/mobileApiResponse";
import {quoteServiceJob} from "@/lib/serviceJobQuote";

export const dynamic="force-dynamic";

/**
 * This is deliberately advisory: legacy service jobs accept staff-entered
 * subtotal, tax, and discount values. The catalog quote helps the native form
 * populate fields, but is never substituted for those staff values.
 */
export async function POST(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId}=await params,parsed=mobileServiceJobPreviewRequestSchema.safeParse(await request.json().catch(()=>null));
  if(!parsed.success)throw new MobileApiError("VALIDATION_FAILED","Use valid service-job amounts.",400);
  const context=await createMobileAuthorizationContext(request),workspace=requireMobileWorkspace(context,businessId);
  if(!canManageCustomers(workspace.membershipRole))throw new MobileApiError("FORBIDDEN","Office booking access is required.",403);
  const input=parsed.data;
  let catalogSuggestion:null|{serviceId:string;subtotalCents:number}=null;
  if(input.serviceId){
   const {data:service,error}=await context.supabase.from("services").select("id,business_id,name,price_amount,active").eq("business_id",businessId).eq("id",input.serviceId).eq("is_deleted",false).maybeSingle();
   if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Service catalog is unavailable.",503,true);
   if(!service||!service.active)throw new MobileApiError("NOT_FOUND","Service not found.",404);
   // quoteServiceJob is used only for the optional catalog suggestion. Tax is
   // disabled here because web service jobs intentionally accept manual tax.
   const quote=await quoteServiceJob({businessId,services:[{id:service.id,businessId:service.business_id,name:service.name,priceCents:Math.round(Number(service.price_amount)*100),active:true}],lines:[{serviceId:service.id,quantity:1}],tax:{taxEnabled:false,calculationMethod:"manual",manualTaxRateBasisPoints:0,displayMode:"exclusive",defaultInvoiceItemTaxable:false}});
   catalogSuggestion={serviceId:service.id,subtotalCents:quote.subtotalCents};
  }
  return mobileSuccess(mobileServiceJobPreviewDataSchema.parse({subtotalCents:input.subtotalCents,taxCents:input.taxCents,discountCents:input.discountCents,totalCents:input.subtotalCents+input.taxCents-input.discountCents,catalogSuggestion}),requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
const unsupported=()=>mobileError(new MobileApiError("NOT_FOUND","This method is not supported.",405),newMobileRequestId(),{headers:{allow:"POST"}});
export const GET=unsupported;export const PUT=unsupported;export const PATCH=unsupported;export const DELETE=unsupported;
