import {randomUUID} from "node:crypto";
import {fetchExpoReceipts} from "@/lib/mobilePush/expoReceipts";

type Db={rpc:any};
type ReceiptRow={id:string;provider_outcome:Record<string,unknown>;receipt_attempt_count:number};
async function bounded<T>(work:Promise<T>,ms:number):Promise<T>{return await Promise.race([work,new Promise<T>((_,reject)=>setTimeout(()=>reject(new Error("receipt operation timeout")),Math.max(1,ms)))])}
export async function reconcileMobilePushReceipts(db:Db,options:{batch?:number;budgetMs?:number;rpcTimeoutMs?:number;request?:typeof fetch}={}){
 const batch=Math.min(100,Math.max(1,options.batch??100)),deadline=Date.now()+(options.budgetMs??8000),rpcTimeout=options.rpcTimeoutMs??2000,owner=`mobile-push-receipts:${randomUUID()}`;
 const claimResult=await bounded(db.rpc("claim_inbound_message_push_receipts",{p_limit:batch,p_lease_owner:owner}),Math.min(rpcTimeout,Math.max(1,deadline-Date.now()))) as {data:any;error:any};
 const {data:claimed,error}=claimResult;
 if(error) throw new Error(`receipt claim failed: ${error.code??"rpc_error"}`);
 const rows=(claimed??[]) as ReceiptRow[];
 if(Date.now()>deadline) return {claimed:rows.length,processed:0,incomplete:rows.length,confirmed:0,permanent:0,temporary:0,uncertain:0,completionFailures:0,timedOut:true};
 const results=await fetchExpoReceipts(rows.map(row=>String(row.provider_outcome?.ticket_id)),options.request??fetch,Math.max(1,deadline-Date.now()));
 let confirmed=0,permanent=0,temporary=0,uncertain=0,completionFailures=0;
 let processed=0;
 for(const row of rows){
  if(Date.now()>deadline) break;
  const ticketId=String(row.provider_outcome?.ticket_id),result=results.get(ticketId)??{kind:"uncertain",reason:"missing_receipt"};
  const attempts=Number(row.receipt_attempt_count??0),exhausted=attempts>=6;
  const next=!exhausted?new Date(Date.now()+Math.min(3600,(2**Math.min(attempts,8))*60)*1000).toISOString():null;
  const status=result.kind==="confirmed"?"confirmed":result.kind==="permanent_failure"?"permanent_failure":"uncertain";
  const expected=typeof row.provider_outcome?.device_registration_updated_at==="string"?row.provider_outcome.device_registration_updated_at:null;
  const reason="reason" in result?result.reason:status;
  const completionResult=await bounded(db.rpc("complete_inbound_message_push_receipt",{p_id:row.id,p_lease_owner:owner,p_receipt_status:status,p_provider_outcome:{receipt_status:status,receipt_reason:status==="uncertain"&&exhausted?"receipt_retry_exhausted":reason},p_next_attempt_at:status==="uncertain"?next:null,p_deactivate_invalid_device:status==="permanent_failure"&&reason==="invalid_device",p_expected_registration_updated_at:expected}),Math.min(rpcTimeout,Math.max(1,deadline-Date.now()))) as {data:any;error:any};
  const {data,error:completionError}=completionResult;
  if(completionError||data!==true){completionFailures++;continue;}
  processed++;
  if(status==="confirmed")confirmed++;else if(status==="permanent_failure")permanent++;else if(result.kind==="temporary")temporary++;else uncertain++;
 }
 return {claimed:rows.length,processed, incomplete:rows.length-processed,confirmed,permanent,temporary,uncertain,completionFailures,timedOut:Date.now()>deadline||processed<rows.length};
}
