import {NextResponse} from "next/server";
import {stripeClient,stripeConnectBaseUrl} from "@/lib/stripeConnect";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {reconcileSubscription} from "@/lib/pricing/subscriptionReconciliation";

export const runtime="nodejs";

export async function GET(request:Request){
 const sessionId=new URL(request.url).searchParams.get("session_id");
 const base=stripeConnectBaseUrl(),db=getSupabaseAdmin();
 if(!sessionId||!db)return NextResponse.redirect(`${base}/app`);
 try{
  const session=await stripeClient().checkout.sessions.retrieve(sessionId);
  const businessId=session.metadata?.business_id,slug=session.metadata?.business_slug,source=session.metadata?.return_source;
  const sub=typeof session.subscription==="string"?session.subscription:session.subscription?.id;
  if(session.metadata?.purpose!=="servonas_subscription"||!businessId||!slug||!sub||session.status!=="complete")
   throw new Error("Unverified checkout.");
  const {data:record,error}=await db.from("business_platform_subscriptions")
   .select("stripe_checkout_session_id").eq("business_id",businessId).maybeSingle();
  if(error||record?.stripe_checkout_session_id!==session.id)throw new Error("Checkout association mismatch.");
  await reconcileSubscription(db,businessId,sub);
  const destination=source==="onboarding"?`/onboarding?business=${encodeURIComponent(slug)}`:
   `/app/${encodeURIComponent(slug)}/settings?success=${encodeURIComponent("Subscription billing updated.")}`;
  return NextResponse.redirect(`${base}${destination}`);
 }catch{
  return NextResponse.redirect(`${base}/app?error=${encodeURIComponent("Subscription confirmation is pending. Refresh billing status or retry.")}`);
 }
}
