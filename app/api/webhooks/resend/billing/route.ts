import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {verifyResendBillingSignature} from "@/lib/pricing/resendBillingWebhook";

export const runtime="nodejs";
const supported=new Set(["email.sent","email.delivered","email.delivery_delayed","email.bounced","email.failed","email.complained","email.suppressed"]);
export async function POST(request:Request){
 const secret=process.env.RESEND_BILLING_WEBHOOK_SECRET;
 if(!secret)return NextResponse.json({error:"Webhook unavailable"},{status:503});
 const raw=await request.text();
 const id=verifyResendBillingSignature(raw,request.headers,secret);
 if(!id)return NextResponse.json({error:"Invalid signature"},{status:401});
 let event:{type?:string;created_at?:string;data?:{email_id?:string}};
 try{event=JSON.parse(raw);}catch{return NextResponse.json({error:"Invalid payload"},{status:400});}
 if(!event||!supported.has(event.type??""))return NextResponse.json({received:true});
 if(!event.data?.email_id||!event.created_at||!Number.isFinite(Date.parse(event.created_at)))
  return NextResponse.json({error:"Invalid event"},{status:400});
 const db=getSupabaseAdmin();
 if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 const {error}=await db.rpc("p0_record_billing_delivery_event",{p_event_id:id,p_message_id:event.data.email_id,p_type:event.type,p_at:event.created_at});
 if(error)return NextResponse.json({error:"Delivery event not recorded"},{status:503});
 return NextResponse.json({received:true});
}
