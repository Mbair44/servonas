import {NextResponse} from "next/server";
import {authorizationContext,authorizationCurrent,authorizationAcceptedCurrent,savedAuthorizationCard,idOf} from "@/lib/bookingManage/paymentAuthorization";
import {stripeClient} from "@/lib/stripeConnect";

export async function POST(request:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params,body=await request.json().catch(()=>null);
 const context=await authorizationContext(token,String(body?.requestId??""));
 if(!context)return NextResponse.json({error:"Authorization link unavailable."},{status:404});
 const {db,authorization:a,booking:b,account}=context;
 if(body?.action==="confirm"&&authorizationAcceptedCurrent(a,b)&&body.setupIntentId===a.stripe_setup_intent_id)return NextResponse.json({ok:true});
 if(!authorizationCurrent(a,b))return NextResponse.json({error:"This authorization has expired or the booking changed. Request a new link."},{status:409});
 try{
  if(body?.action==="setup"){
   const replace=body.replace===true;
   const card=replace?null:await savedAuthorizationCard(account,a.stripe_customer_id,a.stripe_payment_method_id);
   if(!replace&&a.stripe_payment_method_id&&!card)return NextResponse.json({error:"The saved card is unavailable. Choose another card."},{status:409});
   const intent=await stripeClient().setupIntents.create({customer:a.stripe_customer_id,usage:"off_session",payment_method_types:["card"],
    ...(card?{payment_method:card.id}:{}),metadata:{business_id:b.business_id,booking_id:b.id,authorization_id:a.id,kind:"jira136_reauth_v1",method_choice:replace?"new":"saved"}},
    {stripeAccount:account,idempotencyKey:`jira136-setup:${a.id}:${replace?"new":"saved"}`});
   if(!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)throw new Error("Stripe unavailable");
   return NextResponse.json({clientSecret:intent.client_secret,connectedAccount:account,publishableKey:process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,saved:!!card});
  }
  if(body?.action!=="confirm"||typeof body.setupIntentId!=="string")return NextResponse.json({error:"Invalid action."},{status:400});
  const intent=await stripeClient().setupIntents.retrieve(body.setupIntentId,{stripeAccount:account});
  const method=idOf(intent.payment_method),meta=intent.metadata??{};
  if(intent.status!=="succeeded"||intent.usage!=="off_session"||idOf(intent.customer)!==a.stripe_customer_id||
   meta.business_id!==b.business_id||meta.booking_id!==b.id||meta.authorization_id!==a.id||meta.kind!=="jira136_reauth_v1"||
   !method||(meta.method_choice!=="new"&&a.stripe_payment_method_id&&a.stripe_payment_method_id!==method)||
   !await savedAuthorizationCard(account,a.stripe_customer_id,method))throw new Error("Invalid setup");
  const {error}=await db.rpc("confirm_booking_payment_authorization",{p_business:b.business_id,p_booking:b.id,p_request:a.id,
   p_customer:a.stripe_customer_id,p_method:method,p_setup:intent.id,p_new_method:meta.method_choice==="new"});
  if(error)return NextResponse.json({error:"Booking changed or payment needs review. Request a new link."},{status:409});
  return NextResponse.json({ok:true});
 }catch{return NextResponse.json({error:"Authorization could not be verified. No charge was made."},{status:502});}
}
