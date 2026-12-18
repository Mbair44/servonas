import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {dispatchInboundMessagePushes} from "@/lib/mobilePush/dispatcher";
import {dispatchBookingPaymentPushes} from "@/lib/mobilePush/bookingPayment";
export const runtime="nodejs";
export async function GET(request:Request){
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 try{
  const [inbound,payments]=await Promise.allSettled([dispatchInboundMessagePushes(db),dispatchBookingPaymentPushes(db)]);
  if(inbound.status==="rejected"||payments.status==="rejected")throw new Error("A push worker failed.");
  return NextResponse.json({ok:true,...inbound.value,payments:payments.value});
 }catch(error){console.error("Mobile push worker failed",{message:error instanceof Error?error.message:"unknown"});return NextResponse.json({error:"Push worker failed"},{status:500});}
}
