import {mobileRentalBookingDataSchema,mobileRentalBookingRequestSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileError,mobileSuccess} from "@/lib/mobileApiResponse";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {canManageCustomers} from "@/lib/access";
import {claimManualBookingAllowance,finalizeManualBookingAllowance} from "@/lib/pricing/manualBookings";
import {ensureRentalBookingJob} from "@/lib/rentalBookingJob";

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
  let customer=input.data.customer;
  if(customer.existingCustomerId){const {data:existing,error}=await context.supabase.from("customers").select("first_name,last_name,email,phone").eq("business_id",businessId).eq("id",customer.existingCustomerId).eq("is_deleted",false).maybeSingle();if(error||!existing)throw new MobileApiError("NOT_FOUND","Customer not found.",404);customer={...customer,firstName:existing.first_name??undefined,lastName:existing.last_name??undefined,email:existing.email??undefined,phone:existing.phone??undefined};}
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
