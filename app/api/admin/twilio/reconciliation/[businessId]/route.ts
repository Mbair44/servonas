import {NextResponse} from "next/server";
import {requireTwilioPlatformAdmin,uuidPattern} from "@/lib/twilio/adminRoute";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {reconcileSmsReceipt} from "@/lib/twilio/messageUsage";
import {reconcileLegacySmsReply} from "@/lib/twilio/legacySmsReconciliation";
import {validReceiptId,validMessageSid} from "@/lib/twilio/smsSendReceipts";

type Context={params:Promise<{businessId:string}>};
export async function GET(_request:Request,{params}:Context){
 const unauthorized=await requireTwilioPlatformAdmin();if(unauthorized)return unauthorized;
 const {businessId}=await params,db=getSupabaseAdmin();if(!uuidPattern.test(businessId)||!db)return NextResponse.json({error:"Invalid business or storage unavailable."},{status:400});
 const [receipts,requests]=await Promise.all([
  db.from("tenant_sms_send_receipts").select("id,account_sid,message_sid,state,failure_stage,created_at").eq("business_id",businessId).in("state",["reserved","accepted","pending"]).order("created_at").limit(100),
  db.from("customer_message_send_requests").select("request_id,created_at").eq("business_id",businessId).is("provider_message_id",null).order("created_at").limit(100)
 ]);
 if(receipts.error||requests.error)return NextResponse.json({error:"Reconciliation inventory unavailable."},{status:502});
 return NextResponse.json({receipts:receipts.data,unconfirmedRequests:requests.data});
}
export async function POST(request:Request,{params}:Context){
 const unauthorized=await requireTwilioPlatformAdmin();if(unauthorized)return unauthorized;
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return NextResponse.json({error:"Invalid origin."},{status:403});
 const {businessId}=await params,body=await request.json().catch(()=>null);
 if(!uuidPattern.test(businessId)||!body||!validReceiptId(body.id??"")||!["receipt","legacy_reply"].includes(body.kind))return NextResponse.json({error:"Invalid reconciliation request."},{status:400});
 try{
  if(body.kind==="legacy_reply")return NextResponse.json(await reconcileLegacySmsReply(businessId,body.id));
  if(!/^AC[0-9A-Za-z]{32}$/.test(body.accountSid??""))return NextResponse.json({error:"Invalid account SID."},{status:400});
  if(body.messageSid!==undefined&&!validMessageSid(body.messageSid))return NextResponse.json({error:"Invalid message SID."},{status:400});
  return NextResponse.json(await reconcileSmsReceipt(businessId,body.accountSid,body.id,body.messageSid));
 }catch{return NextResponse.json({error:"Reconciliation failed. Verify the tenant, provider SID and request records. No SMS was sent."},{status:409});}
}
