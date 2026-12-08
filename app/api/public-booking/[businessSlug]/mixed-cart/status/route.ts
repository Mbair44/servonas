import {NextResponse} from "next/server";
import {loadPublicBookingSettings} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {checkoutAttemptId} from "@/lib/checkoutObservability";

export async function GET(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
  const {businessSlug}=await params;
  const attempt=checkoutAttemptId(new URL(request.url).searchParams.get("attemptId"));
  const settings=await loadPublicBookingSettings(businessSlug);
  const db=getSupabaseAdmin();
  if(!settings||!db)return NextResponse.json({status:"unknown"},{status:404,headers:{"Cache-Control":"no-store"}});
  const {data,error}=await db.from("mixed_checkout_payment_state")
    .select("status,session_id,booking_id,submitted_at")
    .eq("business_id",settings.business_id).eq("checkout_attempt_id",attempt).maybeSingle();
  if(error||!data)return NextResponse.json({status:"unknown",attemptId:attempt},{headers:{"Cache-Control":"no-store"}});
  return NextResponse.json({
    status:data.status==="session_attached"?"checkout_ready":data.status,
    hasStripeSession:Boolean(data.session_id),bookingId:data.booking_id,submittedAt:data.submitted_at,
  },{headers:{"Cache-Control":"no-store"}});
}
