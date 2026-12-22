import {NextResponse} from "next/server";
import Stripe from "stripe";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeClient} from "@/lib/stripeConnect";
import {reconcileSubscription} from "@/lib/pricing/subscriptionReconciliation";

export const runtime="nodejs";

export async function POST(request:Request){
 const key=process.env.STRIPE_SECRET_KEY,secret=process.env.STRIPE_SUBSCRIPTION_WEBHOOK_SECRET,db=getSupabaseAdmin();
 if(!key||!secret||!db)return NextResponse.json({error:"Subscription webhook is not configured."},{status:503});
 const signature=request.headers.get("stripe-signature");
 if(!signature)return NextResponse.json({error:"Missing Stripe signature."},{status:400});
 let event:Stripe.Event;
 try{event=new Stripe(key).webhooks.constructEvent(await request.text(),signature,secret);}
 catch{return NextResponse.json({error:"Invalid signature."},{status:400});}
 if(event.type==="checkout.session.expired"){
  const session=event.data.object as Stripe.Checkout.Session;
  if(session.metadata?.purpose==="servonas_subscription"&&session.metadata.business_id){
   const {error}=await db.rpc("p0_release_expired_trial",{p_business:session.metadata.business_id,p_session:session.id});
   if(error)return NextResponse.json({error:"Trial reservation release failed."},{status:500});
  }
  return NextResponse.json({received:true});
 }
 let subscriptionId:string|undefined;
 let businessId:string|undefined;
 if(["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed"].includes(event.type)){
  const session=event.data.object as Stripe.Checkout.Session;
  if(session.metadata?.purpose==="servonas_subscription"){
   businessId=session.metadata.business_id;
   subscriptionId=typeof session.subscription==="string"?session.subscription:session.subscription?.id;
  }
 }else if(["customer.subscription.created","customer.subscription.updated","customer.subscription.deleted"].includes(event.type)){
  const sub=event.data.object as Stripe.Subscription;
  if(sub.metadata.platform==="servonas"){businessId=sub.metadata.business_id;subscriptionId=sub.id;}
 }else if(["invoice.paid","invoice.payment_failed"].includes(event.type)){
  const invoice=event.data.object as Stripe.Invoice&{parent?:{subscription_details?:{subscription?:string|Stripe.Subscription|null}}|null};
  const sub=invoice.parent?.subscription_details?.subscription??invoice.subscription;
  subscriptionId=typeof sub==="string"?sub:sub?.id;
  if(subscriptionId){
   try{const sub=await stripeClient().subscriptions.retrieve(subscriptionId);if(sub.metadata.platform==="servonas")businessId=sub.metadata.business_id;}
   catch{return NextResponse.json({error:"Subscription lookup failed."},{status:500});}
  }
 }
 if(!businessId||!subscriptionId)return NextResponse.json({received:true,ignored:true});
 const createdAt=new Date(event.created*1000).toISOString();
 const {data:token,error}=await db.rpc("acquire_subscription_event",{
  p_event_id:event.id,p_event_type:event.type,p_business_id:businessId,p_subscription_id:subscriptionId,p_created:createdAt,
 });
 if(error)return NextResponse.json({error:"Receipt could not be claimed."},{status:500});
 if(!token){
  const {data:receipt,error:readError}=await db.from("stripe_subscription_event_receipts")
   .select("processing_state").eq("event_id",event.id).maybeSingle();
  if(!readError&&["applied","ignored"].includes(receipt?.processing_state??""))
   return NextResponse.json({received:true,duplicate:true});
  // A live lease is not a successful delivery. Ask Stripe to retry.
  return NextResponse.json({error:"Receipt is processing."},{status:503});
 }
 try{
  const result=await reconcileSubscription(db,businessId,subscriptionId,{id:event.id,token,createdAt});
  return NextResponse.json({received:true,result});
 }catch{
  await db.rpc("fail_subscription_event",{p_event_id:event.id,p_token:token});
  return NextResponse.json({error:"Subscription synchronization failed."},{status:500});
 }
}
