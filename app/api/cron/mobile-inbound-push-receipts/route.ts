import {NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {fetchExpoReceipts} from "@/lib/mobilePush/expoReceipts";
export const runtime="nodejs";
const batch=100,maxAttempts=6;
const retryDelay=(attempt:number)=>Math.min(3600,(2**Math.min(attempt,8))*60);
type ReceiptRow={id:string;business_id:string;device_registration_id:string;provider_outcome:Record<string,unknown>;receipt_attempt_count:number};
async function complete(db:NonNullable<ReturnType<typeof getSupabaseAdmin>>,id:string,owner:string,status:"confirmed"|"permanent_failure"|"uncertain",outcome:Record<string,unknown>,deactivateInvalidDevice=false,nextAttemptAt:string|null=null,expectedRegistrationUpdatedAt:string|null=null){const {data,error}=await db.rpc("complete_inbound_message_push_receipt",{p_id:id,p_lease_owner:owner,p_receipt_status:status,p_provider_outcome:outcome,p_next_attempt_at:nextAttemptAt,p_deactivate_invalid_device:deactivateInvalidDevice,p_expected_registration_updated_at:expectedRegistrationUpdatedAt});if(error||data!==true){console.error("Mobile push receipt completion failed",{id,status,code:error?.code});return false;}return true;}
export async function GET(request:Request){
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 const owner=`mobile-push-receipts:${randomUUID()}`;
 const {data:claimed,error}=await db.rpc("claim_inbound_message_push_receipts",{p_limit:batch,p_lease_owner:owner});
 if(error){console.error("Mobile push receipt claim failed",{code:error.code});return NextResponse.json({error:"Receipt claim failed"},{status:500});}
 const rows=(claimed??[]) as ReceiptRow[],results=await fetchExpoReceipts(rows.map(row=>String(row.provider_outcome?.ticket_id)));
 let confirmed=0,permanent=0,temporary=0,uncertain=0,completionFailures=0;
 for(const row of rows){
  const ticketId=String(row.provider_outcome?.ticket_id),result=results.get(ticketId)??{kind:"uncertain",reason:"missing_receipt"};
  if(result.kind==="confirmed"){const completed=await complete(db,row.id,owner,"confirmed",{receipt_status:"confirmed"});if(!completed){completionFailures++;continue;}confirmed++;continue;}
  if(result.kind==="permanent_failure"){
   const expectedRegistrationUpdatedAt=typeof row.provider_outcome?.device_registration_updated_at==="string"?row.provider_outcome.device_registration_updated_at:null;
   const completed=await complete(db,row.id,owner,"permanent_failure",{receipt_status:"permanent_failure",receipt_reason:result.reason},result.reason==="invalid_device",null,expectedRegistrationUpdatedAt);if(!completed){completionFailures++;continue;}permanent++;continue;
  }
  const attempts=Number(row.receipt_attempt_count??0),exhausted=attempts>=maxAttempts;
  const completed=await complete(db,row.id,owner,"uncertain",{receipt_status:"uncertain",receipt_reason:exhausted?"receipt_retry_exhausted":result.reason},false,exhausted?null:new Date(Date.now()+retryDelay(attempts)*1000).toISOString());if(!completed){completionFailures++;continue;}
  if(result.kind==="temporary")temporary++;else uncertain++;
 }
 return NextResponse.json({ok:completionFailures===0,claimed:rows.length,confirmed,permanent,temporary,uncertain,completionFailures},{status:completionFailures===0?200:500});
}
