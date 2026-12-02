import {mobileRentalBookingDataSchema,mobileRentalBookingRequestSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileError,mobileSuccess} from "@/lib/mobileApiResponse";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {canManageCustomers} from "@/lib/access";
import {claimManualBookingAllowance,finalizeManualBookingAllowance} from "@/lib/pricing/manualBookings";
import {ensureRentalBookingJob} from "@/lib/rentalBookingJob";
import {mobileRentalQuoteFingerprint,previewMobileRentalQuote} from "@/lib/mobileRentalPreview";

export const dynamic="force-dynamic";
const one=<T,>(value:T|T[]|null|undefined)=>Array.isArray(value)?value[0]??null:value??null;

/**
 * Mobile uses the same locked create_assisted_rental_booking RPC as the office
 * workflow. Prices are rebuilt from tenant inventory; callers cannot submit a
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
    if(existing.assisted_pricing_snapshot?.quoteFingerprint!==reviewedFingerprint)throw new MobileApiError("CONFLICT","This request already created a booking with a different quote.",409);
    const jobId=await ensureRentalBookingJob(db,existing.id);
    return mobileSuccess(mobileRentalBookingDataSchema.parse({bookingId:existing.id,bookingNumber:existing.booking_number,jobId,timezone:business.timezone,status:existing.status,totalCents:Number(existing.total_cents),duplicate:true}),requestId);
   }
  }
  let customer=input.data.customer;
  if(customer.existingCustomerId){const {data:existing,error}=await context.supabase.from("customers").select("first_name,last_name,email,phone").eq("business_id",businessId).eq("id",customer.existingCustomerId).eq("is_deleted",false).maybeSingle();if(error||!existing)throw new MobileApiError("NOT_FOUND","Customer not found.",404);customer={...customer,firstName:existing.first_name??undefined,lastName:existing.last_name??undefined,email:existing.email??undefined,phone:existing.phone??undefined};}
  // V2 is opt-in so released clients retain the legacy reservation-only flow.
  if(input.data.reviewedQuoteFingerprint&&input.data.schedule&&input.data.verifiedDelivery){
   const quoteInput={items:input.data.items,addons:input.data.addons??[],schedule:input.data.schedule,promoCode:input.data.promoCode,customerId:input.data.customer.existingCustomerId,delivery:input.data.verifiedDelivery};
   let finalQuote;try{finalQuote=await previewMobileRentalQuote(context.supabase,businessId,quoteInput,["owner","admin"].includes(workspace.membershipRole));}catch(error){const message=error instanceof Error?error.message:"The booking could not be revalidated.";throw new MobileApiError(/unavailable|blocked|outside/i.test(message)?"CONFLICT":"SERVICE_UNAVAILABLE",message,/unavailable|blocked|outside/i.test(message)?409:503);}
   const fingerprint=mobileRentalQuoteFingerprint(finalQuote);if(fingerprint!==input.data.reviewedQuoteFingerprint)throw new MobileApiError("PRECONDITION_FAILED","Quote changed. Review the refreshed quote and submit again.",412,false,{quoteFingerprint:fingerprint,quote:finalQuote.quote,availability:finalQuote.availability,timezone:finalQuote.timezone,delivery:finalQuote.delivery,taxDisplayMode:finalQuote.taxDisplayMode});
   const quote=finalQuote.quote,details={quoteFingerprint:fingerprint,quoteConfirmedAt:new Date().toISOString(),schedule:input.data.schedule,customer:{firstName:customer.firstName,email:customer.email||`mobile-${input.data.idempotencyKey}@no-email.servonas.invalid`,phone:customer.phone,lastName:customer.lastName},deliveryAddress:{address:input.data.delivery.address,city:input.data.delivery.city,zip:input.data.delivery.zip},subtotalCents:quote.subtotalCents,discountCents:quote.discountCents,deliveryFeeCents:quote.deliveryFeeCents,taxCents:quote.taxCents,totalCents:quote.totalCents,depositCents:quote.depositCents,taxableSubtotalCents:quote.taxSnapshot?.lines?.filter((line:any)=>line.taxable).reduce((sum:number,line:any)=>sum+line.amountCents,0)??0,taxSnapshot:quote.taxSnapshot,discountSnapshot:quote.discount,addons:quote.addons.map((line:any)=>({catalogId:line.id.replace(/^addon:/,""),quantity:line.quantity,taxCents:quote.taxSnapshot?.lines?.find((tax:any)=>tax.id===line.id)?.taxCents??0})),deliveryDistanceMiles:finalQuote.delivery?.distanceMiles,deliveryRuleSnapshot:finalQuote.delivery?.snapshot?.rule,deliveryOriginSnapshot:finalQuote.delivery?.snapshot?.origin,deliveryDestinationSnapshot:finalQuote.delivery?.snapshot?.destination,deliveryInsideServiceArea:finalQuote.delivery?.insideServiceArea,deliveryCalculatedAt:finalQuote.delivery?.snapshot?.calculatedAt,deliveryProvider:finalQuote.delivery?.snapshot?.provider,deliveryProviderMetadata:finalQuote.delivery?.snapshot?.providerMetadata};
   allowance=await claimManualBookingAllowance(db,{businessId,requestKey:input.data.idempotencyKey,actorUserId:context.user.id});if(!(allowance as any).allowed)throw new MobileApiError("CONFLICT","The monthly manual booking allowance has been reached.",409);
   const {data,error}=await db.rpc("create_assisted_rental_booking_v2",{p_business_id:businessId,p_request_key:input.data.idempotencyKey,p_items:quote.lines.map((line:any)=>({inventoryItemId:line.id,quantity:line.quantity,unitPriceCents:line.unitPriceCents})),p_quote:details});if(error)throw new MobileApiError(/reserved|unavailable|conflict/i.test(error.message)?"CONFLICT":"SERVICE_UNAVAILABLE",/reserved|unavailable|conflict/i.test(error.message)?"The rental is no longer available.":"The booking could not be created.",/reserved|unavailable|conflict/i.test(error.message)?409:503);
   const created=one(data as {booking_id:string;booking_number:number}|{booking_id:string;booking_number:number}[]);if(!created?.booking_id)throw new MobileApiError("SERVICE_UNAVAILABLE","Booking could not be created.",503,true);await finalizeManualBookingAllowance(db,{usageId:allowance.usageId,bookingId:created.booking_id});allowance=null;const jobId=await ensureRentalBookingJob(db,created.booking_id);const {data:booking}=await db.from("bookings").select("status,total_cents").eq("business_id",businessId).eq("id",created.booking_id).single();return mobileSuccess(mobileRentalBookingDataSchema.parse({bookingId:created.booking_id,bookingNumber:created.booking_number,jobId,timezone:business.timezone,status:booking?.status??"pending",totalCents:Number(booking?.total_cents??quote.totalCents),duplicate:false}),requestId);
  }
  const {data:inventory,error:inventoryError}=await context.supabase.from("inventory_items").select("id,name,daily_price_cents,allow_quantity,stock_quantity").eq("business_id",businessId).eq("active",true).in("id",input.data.items.map(item=>item.inventoryItemId));
  if(inventoryError)throw new MobileApiError("SERVICE_UNAVAILABLE","Rental inventory is unavailable.",503,true);
  const byId=new Map((inventory??[]).map(item=>[item.id,item]));const quantities=new Map<string,number>();for(const item of input.data.items)quantities.set(item.inventoryItemId,(quantities.get(item.inventoryItemId)??0)+item.quantity);
  const items=[] as {inventoryItemId:string;quantity:number;unitPriceCents:number}[];for(const [id,quantity] of quantities){const item=byId.get(id);if(!item||quantity>(item.allow_quantity?item.stock_quantity:Math.min(1,item.stock_quantity)))throw new MobileApiError("CONFLICT","A selected rental is unavailable.",409);items.push({inventoryItemId:id,quantity,unitPriceCents:Number(item.daily_price_cents)});}
  allowance=await claimManualBookingAllowance(db,{businessId,requestKey:input.data.idempotencyKey,actorUserId:context.user.id});if(!(allowance as any).allowed)throw new MobileApiError("CONFLICT","The monthly manual booking allowance has been reached.",409);
  const details={rentalDate:input.data.rentalDate,firstName:customer.firstName,lastName:customer.lastName,email:customer.email||`mobile-${input.data.idempotencyKey}@no-email.servonas.invalid`,phone:customer.phone,address:input.data.delivery.address,city:input.data.delivery.city,zip:input.data.delivery.zip,discount:0,delivery:0,tax:0,deposit:0,staffAddons:[],smsConsent:false};
  const {data,error}=await db.rpc("create_assisted_rental_booking",{p_business_id:businessId,p_request_key:input.data.idempotencyKey,p_items:items,p_details:details});
  if(error)throw new MobileApiError(error.code==="23505"?"CONFLICT":"CONFLICT",error.code==="23505"?"This booking is already being created.":"The rental is no longer available.",409);
  const created=one(data as {booking_id:string;booking_number:number}|{booking_id:string;booking_number:number}[]);if(!created?.booking_id)throw new MobileApiError("SERVICE_UNAVAILABLE","Booking could not be created.",503,true);
  await finalizeManualBookingAllowance(db,{usageId:allowance.usageId,bookingId:created.booking_id});allowance=null;
  const jobId=await ensureRentalBookingJob(db,created.booking_id);
  const {data:booking}=await db.from("bookings").select("status,total_cents").eq("business_id",businessId).eq("id",created.booking_id).single();
  return mobileSuccess(mobileRentalBookingDataSchema.parse({bookingId:created.booking_id,bookingNumber:created.booking_number,jobId,timezone:business.timezone,status:booking?.status??"pending",totalCents:Number(booking?.total_cents??0),duplicate:false}),requestId);
 }catch(error){if(allowance)await finalizeManualBookingAllowance(getSupabaseAdmin()!,{usageId:allowance.usageId,failed:true}).catch(()=>undefined);return handleMobileApiError(error,requestId);}
}
const unsupported=()=>mobileError(new MobileApiError("NOT_FOUND","This method is not supported.",405),newMobileRequestId(),{headers:{allow:"POST"}});export const GET=unsupported;export const PUT=unsupported;export const PATCH=unsupported;export const DELETE=unsupported;
