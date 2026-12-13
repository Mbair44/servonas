export type ExpoReceiptResult={kind:"confirmed"}|{kind:"permanent_failure";reason:string}|{kind:"temporary";reason:string}|{kind:"uncertain";reason:string};
type Receipt={status?:unknown;details?:{error?:unknown}};
type FetchLike=typeof fetch;
const retryableErrors=new Set(["TOO_MANY_NOTIFICATIONS","TOO_MANY_REQUESTS","RATE_LIMITED","MESSAGE_RATE_EXCEEDED","MessageRateExceeded","SERVICE_UNAVAILABLE","INTERNAL_SERVER_ERROR"]);
export function classifyExpoReceipt(ticketId:string,body:unknown):ExpoReceiptResult{
 if(!body||typeof body!=="object"||Array.isArray(body))return {kind:"uncertain",reason:"malformed_receipt_response"};
 const data=(body as {data?:unknown}).data;
 if(!data||typeof data!=="object"||Array.isArray(data))return {kind:"uncertain",reason:"malformed_receipt_response"};
 const receipt=(data as Record<string,unknown>)[ticketId];
 if(!receipt||typeof receipt!=="object"||Array.isArray(receipt))return {kind:"uncertain",reason:"missing_receipt"};
 const result=receipt as Receipt,providerError=typeof result.details?.error==="string"?result.details.error:null;
 if(result.status==="ok")return {kind:"confirmed"};
 if(result.status==="error"&&providerError==="DeviceNotRegistered")return {kind:"permanent_failure",reason:"invalid_device"};
 if(result.status==="error"&&providerError==="InvalidCredentials")return {kind:"permanent_failure",reason:"provider_credentials_invalid"};
 if(result.status==="error"&&providerError&&retryableErrors.has(providerError))return {kind:"temporary",reason:providerError};
 if(result.status==="error")return {kind:"permanent_failure",reason:providerError??"expo_receipt_error"};
 return {kind:"uncertain",reason:"malformed_receipt_response"};
}
export async function fetchExpoReceipts(ticketIds:string[],request:FetchLike=fetch,timeoutMs=30_000):Promise<Map<string,ExpoReceiptResult>>{
 if(ticketIds.length===0)return new Map();
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),Math.max(1,timeoutMs));
 try{
  const response=await request("https://exp.host/--/api/v2/push/getReceipts",{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({ids:ticketIds}),signal:controller.signal});
  if(response.status===429)return new Map(ticketIds.map(id=>[id,{kind:"temporary",reason:"http_429"}]));
  if(response.status>=500)return new Map(ticketIds.map(id=>[id,{kind:"uncertain",reason:`http_${response.status}`}]));
  if(!response.ok)return new Map(ticketIds.map(id=>[id,{kind:"uncertain",reason:`http_${response.status}`}]));
  let body:unknown=null;let bodyTimer:ReturnType<typeof setTimeout>|undefined;let bodyRejectTimer:ReturnType<typeof setTimeout>|undefined;
  try{bodyTimer=setTimeout(()=>controller.abort(),Math.max(1,timeoutMs));body=await Promise.race([response.json(),new Promise<never>((_,reject)=>{bodyRejectTimer=setTimeout(()=>reject(new Error("receipt response body timeout")),Math.max(1,timeoutMs));})]).catch(()=>null);}finally{if(bodyTimer)clearTimeout(bodyTimer);if(bodyRejectTimer)clearTimeout(bodyRejectTimer);}
  return new Map(ticketIds.map(id=>[id,classifyExpoReceipt(id,body)]));
 }catch{return new Map(ticketIds.map(id=>[id,{kind:"uncertain",reason:"request_failed"}]));}
 finally{clearTimeout(timeout);}
}
