import {createHash,timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {loadPublicBookingSettings} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {checkoutAttemptId} from "@/lib/checkoutObservability";
import {stripeClient} from "@/lib/stripeConnect";

function sameHash(left:string,right:string){
  const a=Buffer.from(left),b=Buffer.from(right);
  return a.length===b.length&&timingSafeEqual(a,b);
}

export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
  const {businessSlug}=await params;
  const body=await request.json().catch(()=>({})) as {attemptId?:string;identity?:string};
  const attempt=checkoutAttemptId(body.attemptId);
  const cookie=request.headers.get("cookie")?.match(/(?:^|;\s*)servonas-mixed-checkout=([^;]+)/)?.[1]??"";
  const settings=await loadPublicBookingSettings(businessSlug);
  const db=getSupabaseAdmin();
  if(!settings||!db)return NextResponse.json({status:"unknown"},{status:404,headers:{"Cache-Control":"no-store"}});
  const {data,error}=await db.from("mixed_checkout_payment_state")
    .select("status,session_id,submitted_at,account_id,verified_checkout_session_id,identity_token_hash")
    .eq("business_id",settings.business_id).eq("checkout_attempt_id",attempt).maybeSingle();
  if(error||!data||!body.identity||!data.identity_token_hash||!sameHash(createHash("sha256").update(body.identity).digest("hex"),data.identity_token_hash)||cookie!==data.verified_checkout_session_id)
    return NextResponse.json({status:"unknown"},{status:404,headers:{"Cache-Control":"no-store"}});
  let resumeUrl:string|undefined;
  if(data.session_id&&data.account_id){
    try{
      const session=await stripeClient().checkout.sessions.retrieve(data.session_id,{}, {stripeAccount:data.account_id});
      if(session.status==="open"&&session.url)resumeUrl=session.url;
    }catch{
      return NextResponse.json({status:"reconciliation_required"},{headers:{"Cache-Control":"no-store"}});
    }
  }
  return NextResponse.json({
    status:data.status==="session_attached"?"checkout_ready":data.status,
    ...(resumeUrl?{resumeUrl}:{}),submittedAt:data.submitted_at,
  },{headers:{"Cache-Control":"no-store"}});
}
