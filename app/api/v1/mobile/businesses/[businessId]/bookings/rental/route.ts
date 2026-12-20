import {scheduleBookingPush} from "@/lib/bookingPush/schedule";
import {mobileRentalBookingDataSchema,mobileRentalBookingRequestSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileError,mobileSuccess} from "@/lib/mobileApiResponse";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {canManageCustomers} from "@/lib/access";
import {claimManualBookingAllowance,finalizeManualBookingAllowance} from "@/lib/pricing/manualBookings";
import {validateMobileRentalTechnicians,saveMobileRentalTechnicians,mobileRentalTechniciansMatch} from "@/lib/mobileRentalAssignments";
import {ensureRentalBookingJob} from "@/lib/rentalBookingJob";
import {mobileRentalQuoteFingerprint,previewMobileRentalQuote} from "@/lib/mobileRentalPreview";

export const dynamic="force-dynamic";
const one=<T,>(value:T|T[]|null|undefined)=>Array.isArray(value)?value[0]??null:value??null;
const bookingNumber=(value:unknown)=>{
 const number=typeof value==="number"||typeof value==="string"&&/^[1-9]\d*$/.test(value)?Number(value):NaN;
 if(!Number.isSafeInteger(number)||number<0)throw new MobileApiError("SERVICE_UNAVAILABLE","The booking reference could not be returned. Retry with the same request key.",503,true);
 return number;
};

/**
 * Mobile V2 uses the canonical locked reservation workflow.
 * Prices are rebuilt from tenant inventory; callers cannot submit a
 * unit price, discount, tax, deposit, payment request, or notification action.
 */
export async function POST(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();let allowance:{usageId:string|null}|null=null;
 try{
  const {businessId}=await params,input=mobileRentalBookingRequestSchema.safeParse(await request.json().catch(()=>null));
  if(!input.success)throw new MobileApiError("VALIDATION_FAILED","Use a valid customer, delivery address, rental date, and inventory selection.",400);
  const context=await createMobileAuthorizationContext(request),workspace=requireMobileWorkspace(context,businessId);
  if(!canManageCustomers(workspace.membershipRole))throw new MobileApiError("FORBIDDEN","Office booking access is required.",403);
  const db=getSupabaseAdmin();if(!db)throw new MobileApiError("SERVICE_UNAVAILABLE","Booking service is unavailable.",503,true);
  const {data:business,error:businessError}=await context.supabase.from("businesses").select("id,name,timezone,industry_profile").eq("id",businessId).maybeSingle();
  if(businessError||!business)throw new MobileApiError("FORBIDDEN","This workspace is unavailable.",403);
  if(business.industry_profile!=="party_rental")throw new MobileApiError("VALIDATION_FAILED","Rental booking is not enabled for this workspace.",409);
  const reviewedFingerprint=input.data.reviewedQuoteFingerprint;
  if(reviewedFingerprint){
   const {data:existing,error}=await db.from("bookings").select("id,booking_number,assisted_pricing_snapshot,status,total_cents").eq("business_id",businessId).eq("assisted_request_key",input.data.idempotencyKey).maybeSingle();
   if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","The booking could not be recovered.",503,true);
   if(existing){
    if(existing.assisted_pricing_snapshot?.creationMode&&existing.assisted_pricing_snapshot.creationMode!=="create_only")throw new MobileApiError("CONFLICT","This request key belongs to a different booking action.",409);
    if(existing.assisted_pricing_snapshot?.quoteFingerprint!==reviewedFingerprint)throw new MobileApiError("CONFLICT","This request already created a booking with a different quote.",409);
    const jobId=await ensureRentalBookingJob(db,existing.id);
    const assignmentPending=input.data.technicianIds===undefined?undefined:!await mobileRentalTechniciansMatch(context.supabase,businessId,jobId,input.data.technicianIds);
    return mobileSuccess(mobileRentalBookingDataSchema.parse({...(assignmentPending===undefined?{}:{assignmentPending}),bookingId:existing.id,bookingNumber:bookingNumber(existing.booking_number),jobId,timezone:business.timezone,status:existing.status,totalCents:Number(existing.total_cents),duplicate:true}),requestId);
   }
  }
  if(input.data.technicianIds!==undefined){
   const eligibility=await validateMobileRentalTechnicians(context.supabase,businessId,input.data.technicianIds);
   if(eligibility==="unavailable")throw new MobileApiError("SERVICE_UNAVAILABLE","Employee eligibility could not be checked. Please try again.",503,true);
   if(eligibility==="ineligible")throw new MobileApiError("VALIDATION_FAILED","A selected employee is no longer available for assignment. Refresh the employee list.",400);
  }
  let customer=input.data.customer;
  if(customer.existingCustomerId){const {data:existing,error}=await context.supabase.from("customers").select("first_name,last_name,email,phone").eq("business_id",businessId).eq("id",customer.existingCustomerId).eq("is_deleted",false).maybeSingle();if(error||!existing)throw new MobileApiError("NOT_FOUND","Customer not found.",404);customer={...customer,firstName:existing.first_name??undefined,lastName:existing.last_name??undefined,email:existing.email??undefined,phone:existing.phone??undefined};}
  // Mobile rental creation requires an authoritative reviewed quote.
  if(input.data.reviewedQuoteFingerprint&&input.data.schedule&&input.data.verifiedDelivery){
   const quoteInput={items:input.data.items,bundleId:input.data.bundleId,setupProductIds:input.data.setupProductIds??[],addons:input.data.addons??[],schedule:input.data.schedule,promoCode:input.data.promoCode,customerId:input.data.customer.existingCustomerId,customerEmail:customer.email,delivery:input.data.verifiedDelivery};
   let finalQuote;try{finalQuote=await previewMobileRentalQuote(context.supabase,businessId,quoteInput,["owner","admin"].includes(workspace.membershipRole));}catch(error){const message=error instanceof Error?error.message:"The booking could not be revalidated.";throw new MobileApiError(/unavailable|blocked|outside/i.test(message)?"CONFLICT":"SERVICE_UNAVAILABLE",message,/unavailable|blocked|outside/i.test(message)?409:503);}
   const fingerprint=mobileRentalQuoteFingerprint(finalQuote);if(fingerprint!==input.data.reviewedQuoteFingerprint)throw new MobileApiError("PRECONDITION_FAILED","Quote changed. Review the refreshed quote and submit again.",412,false,{quoteFingerprint:fingerprint,quote:finalQuote.quote,availability:finalQuote.availability,timezone:finalQuote.timezone,delivery:finalQuote.delivery,taxDisplayMode:finalQuote.taxDisplayMode});
   const quote=finalQuote.quote;
   const deliveryTax=quote.taxSnapshot.lines.find(line=>line.id==="delivery")!;
   const deliveryRuleSnapshot=finalQuote.delivery?{...finalQuote.delivery.snapshot.rule,taxable:deliveryTax.taxable,taxCents:deliveryTax.taxCents,taxRateBasisPoints:quote.taxSnapshot.settings.calculationMethod==="manual"&&deliveryTax.taxableBasisCents>0?quote.taxSnapshot.settings.manualTaxRateBasisPoints:null,taxCalculationId:quote.taxSnapshot.calculationId}:null;
   const details={quoteFingerprint:fingerprint,quoteConfirmedAt:new Date().toISOString(),schedule:input.data.schedule,customer:{firstName:customer.firstName,email:customer.email||`mobile-${input.data.idempotencyKey}@no-email.servonas.invalid`,phone:customer.phone,lastName:customer.lastName},deliveryAddress:{address:input.data.delivery.address,city:input.data.delivery.city,zip:input.data.delivery.zip},subtotal:quote.subtotalCents,subtotalCents:quote.subtotalCents,discount:quote.discountCents,discountCents:quote.discountCents,delivery:quote.deliveryFeeCents,deliveryFeeCents:quote.deliveryFeeCents,tax:quote.taxCents,taxCents:quote.taxCents,totalCents:quote.totalCents,deposit:quote.depositCents,depositCents:quote.depositCents,taxableSubtotalCents:quote.taxableSubtotalCents,taxSnapshot:quote.taxSnapshot,discountSnapshot:quote.discount,setupService:quote.setupService,addons:quote.addons.map((line:any)=>({catalogId:line.id.replace(/^addon:/,""),quantity:line.quantity,taxCents:quote.taxSnapshot?.lines?.find((tax:any)=>tax.id===line.id)?.taxCents??0})),deliveryDistanceMiles:finalQuote.delivery?.distanceMiles,deliveryRuleSnapshot,deliveryOriginSnapshot:finalQuote.delivery?.snapshot?.origin,deliveryDestinationSnapshot:finalQuote.delivery?.snapshot?.destination,deliveryInsideServiceArea:finalQuote.delivery?.insideServiceArea,deliveryCalculatedAt:finalQuote.delivery?.snapshot?.calculatedAt,deliveryProvider:finalQuote.delivery?.snapshot?.provider,deliveryProviderMetadata:finalQuote.delivery?.snapshot?.providerMetadata};
   allowance=await claimManualBookingAllowance(db,{businessId,requestKey:input.data.idempotencyKey,actorUserId:context.user.id});if(!(allowance as any).allowed)throw new MobileApiError("CONFLICT","The monthly manual booking allowance has been reached.",409);
   const pItems=quote.lines.map((line:any)=>({inventoryItemId:line.id,quantity:line.quantity,unitPriceCents:line.unitPriceCents}));
   const {data,error}=await db.rpc("create_assisted_booking_with_confirmation_origin",{
    p_actor:context.user.id,
    p_business_id:businessId,p_request_key:input.data.idempotencyKey,p_items:pItems,p_details:details,
    p_bundle_id:finalQuote.bundle?.id??null,p_line_allocations:finalQuote.bundle?.lineAllocations??null,
    p_bundle_snapshot:finalQuote.bundle?.bundleSnapshot??null,p_selection_snapshot:finalQuote.bundle?.selectionSnapshot??null,
    p_package_price_cents:finalQuote.bundle?.priceCents??null,p_creation_mode:"create_only",p_mobile_quote:finalQuote.bundle?null:details,
   });if(error)throw new MobileApiError(/reserved|unavailable|conflict/i.test(error.message)?"CONFLICT":"SERVICE_UNAVAILABLE",/reserved|unavailable|conflict/i.test(error.message)?"The rental is no longer available.":"The booking could not be created.",/reserved|unavailable|conflict/i.test(error.message)?409:503);
   const created=one(data as {booking_id:string;booking_number:number|string}|{booking_id:string;booking_number:number|string}[]);if(!created?.booking_id)throw new MobileApiError("SERVICE_UNAVAILABLE","Booking could not be created.",503,true);await finalizeManualBookingAllowance(db,{usageId:allowance.usageId,bookingId:created.booking_id});allowance=null;const jobId=await ensureRentalBookingJob(db,created.booking_id);
   const assignmentPending=input.data.technicianIds===undefined?undefined:!await saveMobileRentalTechnicians(context.supabase,jobId,input.data.technicianIds,input.data.idempotencyKey);
   const {data:booking}=await db.from("bookings").select("status,total_cents").eq("business_id",businessId).eq("id",created.booking_id).single();if(booking?.status==="confirmed")scheduleBookingPush();return mobileSuccess(mobileRentalBookingDataSchema.parse({...(assignmentPending===undefined?{}:{assignmentPending}),bookingId:created.booking_id,bookingNumber:bookingNumber(created.booking_number),jobId,timezone:business.timezone,status:booking?.status??"pending",totalCents:Number(booking?.total_cents??quote.totalCents),duplicate:false}),requestId);
  }
  throw new MobileApiError("VALIDATION_FAILED","Review a rental quote before submitting this booking.",400);
 }catch(error){if(allowance)await finalizeManualBookingAllowance(getSupabaseAdmin()!,{usageId:allowance.usageId,failed:true}).catch(()=>undefined);return handleMobileApiError(error,requestId);}
}
const unsupported=()=>mobileError(new MobileApiError("NOT_FOUND","This method is not supported.",405),newMobileRequestId(),{headers:{allow:"POST"}});export const GET=unsupported;export const PUT=unsupported;export const PATCH=unsupported;export const DELETE=unsupported;
