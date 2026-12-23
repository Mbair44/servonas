"use server";
import {requireWorkspace} from "../workspace";
import {getSupabaseAdmin} from "../supabaseAdmin";
import {issueStaffManageLink} from "./staffLink";
import {authorizationEnabled,createAuthorizationRequest} from "./paymentAuthorization";
import {deliverBookingPaymentLink} from "./paymentAuthorizationNotification";

async function authorized(slug:string,bookingId:string){
 const {business,role,user}=await requireWorkspace(slug);
 if(!["owner","admin"].includes(role)||!authorizationEnabled(business.id))throw new Error("Not authorized.");
 const db=getSupabaseAdmin();if(!db)throw new Error("Unavailable.");
 const {data:b,error}=await db.from("bookings").select("id,job_id,balance_due_cents,total_cents,amount_paid_cents,updated_at,final_payment_authorized_at,final_payment_authorization_version,balance_charge_scheduled_for")
  .eq("business_id",business.id).eq("id",bookingId).maybeSingle();
 if(error||!b)throw new Error("Booking not found.");
 return {db,b,business,user};
}
export async function bookingAuthorizationStatus(slug:string,bookingId:string){
 try{
  const {db,b,business}=await authorized(slug,bookingId);
  const {data:a,error}=await db.from("booking_payment_authorizations").select("status,expires_at,amount_cents,charge_at,booking_revision,total_cents,paid_cents")
   .eq("business_id",business.id).eq("booking_id",bookingId).order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(error)throw error;
  const {data:delivery}=await db.from("booking_payment_request_deliveries").select("status,channel")
   .eq("business_id",business.id).eq("booking_id",bookingId).order("created_at",{ascending:false}).limit(1).maybeSingle();
  const deliveryStatus=delivery?.status==="uncertain"||delivery?.status==="sending"?"Delivery requires review":delivery?.status==="sent"?`Sent by ${delivery.channel}`:null;
  const {data:events}=await db.from("booking_change_audit").select("id,change_type,created_at")
   .eq("business_id",business.id).eq("booking_id",bookingId)
   .in("change_type",["payment_authorization_requested","payment_authorization_accepted","payment_collection_deferred"])
   .order("created_at",{ascending:false}).limit(8);
  const details={deliveryStatus,events:events??[]};
  if(Number(b.balance_due_cents)<=0)return {status:"Paid in full",amount:0,date:null,...details};
  if(b.final_payment_authorized_at&&b.final_payment_authorization_version==="jira136_reauth_v1"&&a?.status==="authorized"&&new Date(a.booking_revision).getTime()===new Date(b.updated_at).getTime()&&Number(a.amount_cents)===Number(b.balance_due_cents))
   return {status:"Automatic payment authorized",amount:Number(a?.amount_cents??0),date:b.balance_charge_scheduled_for,...details};
  if(a?.status==="requested"&&new Date(a.booking_revision).getTime()===new Date(b.updated_at).getTime())return {status:new Date(a.expires_at).getTime()>Date.now()?"Authorization requested":"Authorization expired",amount:Number(a.amount_cents),date:a.charge_at,...details};
  if(b.final_payment_authorized_at&&b.balance_charge_scheduled_for&&!b.final_payment_authorization_version?.startsWith("jira136_reauth"))
   return {status:"Automatic payment authorized",amount:Number(b.balance_due_cents),date:b.balance_charge_scheduled_for,...details};
  return {status:"Manual payment required",amount:Number(b.balance_due_cents),date:null,...details};
 }catch{return null;}
}
export async function chooseBookingCollection(slug:string,bookingId:string,choice:"automatic"|"immediate"|"defer",key:string){
 try{
  if(!["automatic","immediate","defer"].includes(choice)||!/^[a-zA-Z0-9-]{8,100}$/.test(key))throw new Error("Invalid request.");
  const {db,b,business,user}=await authorized(slug,bookingId);
  if(choice==="defer"){
   const {error}=await db.rpc("defer_booking_payment_authorization",{p_business:business.id,p_booking:bookingId,p_actor:user.id});
   if(error)throw new Error("Payment requires review.");
   return {ok:true,message:"Collection deferred. Manual payment required."};
  }
  let url:string;
  if(choice==="automatic"){
   const result=await createAuthorizationRequest({businessId:business.id,bookingId,actorId:user.id,key});
   if(result.duplicate)return {ok:true,message:"Request already recorded. Check delivery status before resending."};
   url=result.url;
  }else{
   // Immediate payment must not race an existing automatic authorization.
   const {error}=await db.rpc("defer_booking_payment_authorization",{p_business:business.id,p_booking:bookingId,p_actor:user.id});
   if(error)throw new Error("Payment requires review.");
   // A normal Manage Booking link opens Pay now without creating a charge.
   const token=await issueStaffManageLink(db,bookingId,business.id);
   const site=(process.env.NEXT_PUBLIC_SITE_URL??"http://localhost:3000").replace(/\/$/,"");
   url=`${site}/manage-booking/${token}`;
  }
  const delivery=await deliverBookingPaymentLink({businessId:business.id,bookingId,key,url,automatic:choice==="automatic"});
  return {ok:true,message:`Payment link ${delivery.status}.`};
 }catch(error){return {ok:false,message:error instanceof Error?error.message:"Request failed."};}
}
