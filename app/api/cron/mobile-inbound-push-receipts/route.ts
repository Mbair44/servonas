import {NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {fetchExpoReceipts} from "@/lib/mobilePush/expoReceipts";
export const runtime="nodejs";
const batch=100,maxAttempts=6;
const retryDelay=(attempt:number)=>Math.min(3600,(2**Math.min(attempt,8))*60);
type ReceiptRow={id:string;business_id:string;device_registration_id:string;provider_outcome:Record<string,unknown>;receipt_attempt_count:number};
export async function GET(request:Request){
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 const owner=`mobile-push-receipts:${randomUUID()}`;
 const {data:claimed,error}=await db.rpc("claim_inbound_message_push_receipts",{p_limit:batch,p_lease_owner:owner});
 if(error){console.error("Mobile push receipt claim failed",{code:error.code});return NextResponse.json({error:"Receipt claim failed"},{status:500});}
 const rows=(claimed??[]) as ReceiptRow[],results=await fetchExpoReceipts(rows.map(row=>String(row.provider_outcome?.ticket_id)));
 let confirmed=0,permanent=0,temporary=0,uncertain=0;
 for(const row of rows){
  const ticketId=String(row.provider_outcome?.ticket_id),result=results.get(ticketId)??{kind:"uncertain",reason:"missing_receipt"};
  if(result.kind==="confirmed"){await db.rpc("complete_inbound_message_push_receipt",{p_id:row.id,p_lease_owner:owner,p_receipt_status:"confirmed",p_provider_outcome:{receipt_status:"confirmed"}});confirmed++;continue;}
  if(result.kind==="permanent_failure"){
   if(result.reason==="invalid_device")await db.from("mobile_device_registrations").update({is_active:false,deactivated_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",row.device_registration_id).eq("business_id",row.business_id);
   await db.rpc("complete_inbound_message_push_receipt",{p_id:row.id,p_lease_owner:owner,p_receipt_status:"permanent_failure",p_provider_outcome:{receipt_status:"permanent_failure",receipt_reason:result.reason}});permanent++;continue;
  }
  const attempts=Number(row.receipt_attempt_count??0),exhausted=attempts>=maxAttempts;
  await db.rpc("complete_inbound_message_push_receipt",{p_id:row.id,p_lease_owner:owner,p_receipt_status:"uncertain",p_next_attempt_at:exhausted?null:new Date(Date.now()+retryDelay(attempts)*1000).toISOString(),p_provider_outcome:{receipt_status:"uncertain",receipt_reason:exhausted?"receipt_retry_exhausted":result.reason}});
  if(result.kind==="temporary")temporary++;else uncertain++;
 }
 return NextResponse.json({ok:true,claimed:rows.length,confirmed,permanent,temporary,uncertain});
}
