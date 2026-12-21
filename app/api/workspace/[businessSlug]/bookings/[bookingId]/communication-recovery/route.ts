import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {rentalEmailDeliveryIsLive} from "@/lib/emailDeliveryMode";
import {isRecoverySameOrigin} from "@/lib/communications/bookingRecoveryAuthorization";
import {authorizeBookingRecoveryWorkspace} from "@/lib/communications/bookingRecoveryWorkspace";
import {BookingRecoveryError} from "@/lib/communications/bookingRecoveryError";
import {readBookingCommunicationRecovery,parseRecoverySend,executeBookingCommunicationRecovery,publicRecoveryPreview} from "@/lib/communications/bookingCommunicationRecoveryService";
import {deliverPaidBookingCommunications} from "@/lib/communications/paidBookingCommunications";

export const dynamic="force-dynamic";
type Context={params:Promise<{businessSlug:string;bookingId:string}>};
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const sendEnabled=()=>process.env.BOOKING_COMMUNICATION_RECOVERY_ENABLED==="true";
function failure(error:unknown){
 if(error instanceof BookingRecoveryError)return json({error:error.message},error.status);
 console.error("Booking communication recovery failed",{errorName:error instanceof Error?error.name:"unknown"});
 return json({error:"Recovery is unavailable."},503);
}

export async function GET(_:Request,{params}:Context){
 try{
  const {businessSlug,bookingId}=await params;
  const workspace=await authorizeBookingRecoveryWorkspace(businessSlug);
  const db=getSupabaseAdmin();if(!db)return json({error:"Recovery is unavailable."},503);
  const snapshot=await readBookingCommunicationRecovery(db,workspace.businessId,bookingId);
  return json({...publicRecoveryPreview(snapshot),sendEnabled:sendEnabled()});
 }catch(error){return failure(error);}
}

export async function POST(request:Request,{params}:Context){
 try{
  if(!isRecoverySameOrigin(request))return json({error:"Same-origin request required."},403);
  if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
   return json({error:"JSON required."},415);
  const {businessSlug,bookingId}=await params;
  const workspace=await authorizeBookingRecoveryWorkspace(businessSlug);
  if(!sendEnabled())return json({error:"Recovery sending is disabled."},503);
  if(Number(request.headers.get("content-length")??0)>4096)return json({error:"Request too large."},413);
  const raw=await request.text();
  if(raw.length>4096)return json({error:"Request too large."},413);
  let body:unknown;try{body=JSON.parse(raw);}catch{return json({error:"Invalid JSON."},400);}
  const kinds=parseRecoverySend(body,bookingId);
  if(kinds.some(kind=>kind!=="sms")&&(!rentalEmailDeliveryIsLive()||!process.env.RESEND_API_KEY||!process.env.EMAIL_FROM))
   return json({error:"Live email delivery is unavailable."},503);
  const db=getSupabaseAdmin();if(!db)return json({error:"Recovery is unavailable."},503);
  // Re-read all evidence after authorization and immediately before dispatch.
  const snapshot=await readBookingCommunicationRecovery(db,workspace.businessId,bookingId);
  const results=await executeBookingCommunicationRecovery(snapshot,kinds,deliverPaidBookingCommunications);
  console.info("Booking communication recovery requested",{businessId:workspace.businessId,bookingId,jobId:snapshot.jobId,actorId:workspace.actorId,results});
  return json({bookingId,jobId:snapshot.jobId,results,reviewProviderStatus:true},results.some(result=>!result.ok)?207:200);
 }catch(error){return failure(error);}
}
