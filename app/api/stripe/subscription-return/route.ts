import {NextResponse} from "next/server";
import {stripeClient,stripeConnectBaseUrl} from "@/lib/stripeConnect";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {reconcileSubscription} from "@/lib/pricing/subscriptionReconciliation";

export const runtime="nodejs";
const privateHeaders={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow"};

function confirmationPage(message:string,retryId?:string){
 const retry=retryId?`<form method="get"><input type="hidden" name="session_id" value="${retryId}"><button type="submit">Check confirmation again</button></form>`:"";
 return new NextResponse(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Subscription confirmation | Servonas</title><main><h1>Subscription confirmation</h1><p>${message}</p>${retry}<p><a href="/login">Sign in to Servonas</a></p></main></html>`,
  {status:retryId?202:200,headers:{...privateHeaders,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}});
}
export async function GET(request:Request){
 const sessionId=new URL(request.url).searchParams.get("session_id");
 const base=stripeConnectBaseUrl(),db=getSupabaseAdmin();
 if(!sessionId||!/^cs_(?:test_|live_)?[A-Za-z0-9_]+$/.test(sessionId)||!db)
  return confirmationPage("This confirmation link is unavailable. Sign in to review billing.");
 let businessId:string,slug:string,source:string|undefined,confirmation="Subscription billing updated.";
 try{
  const session=await stripeClient().checkout.sessions.retrieve(sessionId);
  const id=session.metadata?.business_id,name=session.metadata?.business_slug;
  const sub=typeof session.subscription==="string"?session.subscription:session.subscription?.id;
  if(session.metadata?.purpose!=="servonas_subscription"||!id||!name||!sub||session.status!=="complete")
   return confirmationPage("Confirmation is pending. Please check again or review billing after signing in.",sessionId);
  const {data:record,error}=await db.from("business_platform_subscriptions")
   .select("stripe_checkout_session_id").eq("business_id",id).maybeSingle();
  if(error||record?.stripe_checkout_session_id!==session.id)throw new Error("Checkout association mismatch.");
  await reconcileSubscription(db,id,sub);
  const {data:confirmed,error:confirmationError}=await db.from("business_platform_subscriptions")
   .select("status,plan_key,trial_ends_at").eq("business_id",id).single();
  if(confirmationError||!confirmed)throw new Error("Subscription confirmation unavailable.");
  if(confirmed.status==="trialing"&&confirmed.trial_ends_at&&["growth","scale"].includes(confirmed.plan_key))
   confirmation=`${confirmed.plan_key==="growth"?"Growth":"Scale"} trial confirmed.`;
  businessId=id;slug=name;source=session.metadata.return_source;
 }catch{
  return confirmationPage("Confirmation is pending. Please check again; do not start another subscription.",sessionId);
 }
 const destination=source==="onboarding"?`/onboarding?business=${encodeURIComponent(slug)}`:
  `/app/${encodeURIComponent(slug)}/settings/billing?success=${encodeURIComponent(confirmation)}#servonas-subscription`;
 // Checkout does not establish a Supabase session. Verify the browser identity
 // and membership before sending it into the protected workspace.
 try{
  const supabase=await createSupabaseServerClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(user){
   const {data:member,error}=await db.from("business_members").select("user_id")
    .eq("business_id",businessId).eq("user_id",user.id).maybeSingle();
   if(!error&&member)return NextResponse.redirect(`${base}${destination}`,{headers:privateHeaders});
   return confirmationPage("Your subscription was confirmed. Sign in with the workspace account to manage it.");
  }
 }catch{
  // A missing or expired session must not undo verified billing.
 }
 return NextResponse.redirect(`${base}/login?next=${encodeURIComponent(destination)}`,{headers:privateHeaders});
}
