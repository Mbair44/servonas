export type ExpoPushResult={kind:"accepted";ticketId:string}|{kind:"invalid_token";reason:string}|{kind:"temporary";reason:string}|{kind:"rejected";reason:string;details:Record<string,unknown>}|{kind:"uncertain";reason:string};
type FetchLike=typeof fetch;
type ExpoTicket={status?:unknown;id?:unknown;details?:{error?:unknown}};
const retryableExpoErrors=new Set(["TOO_MANY_NOTIFICATIONS","TOO_MANY_REQUESTS","RATE_LIMITED","MESSAGE_RATE_EXCEEDED","SERVICE_UNAVAILABLE","INTERNAL_SERVER_ERROR"]);
export async function sendExpoIncomingMessagePush(input:{token:string;businessId:string;messageId:string;conversationKey:string|null;title:string},request:FetchLike=fetch):Promise<ExpoPushResult>{
 if(!/^ExponentPushToken\[[^\]]+\]$|^ExpoPushToken\[[^\]]+\]$/.test(input.token))return {kind:"invalid_token",reason:"invalid_token_format"};
 let response:Response;const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45_000);try{response=await request("https://exp.host/--/api/v2/push/send",{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({to:input.token,title:input.title,body:"New customer text message",sound:"default",data:{businessId:input.businessId,messageId:input.messageId,conversationKey:input.conversationKey}}),signal:controller.signal});}catch{return {kind:"uncertain",reason:"request_failed"};}finally{clearTimeout(timeout);}
 // A timeout or 5xx may have been accepted upstream despite the missing receipt.
 // Expo has no idempotency key, so those become terminally uncertain; only 429 is
 // retried because it explicitly says no delivery was accepted.
 if(response.status>=500)return {kind:"uncertain",reason:`http_${response.status}`};
 if(response.status===429)return {kind:"temporary",reason:"http_429"};
 if(!response.ok)return {kind:"uncertain",reason:`http_${response.status}`};
 const body=await response.json().catch(()=>null) as {data?:ExpoTicket|ExpoTicket[];errors?:{code?:unknown}[]}|null;
 if(!body||typeof body!=="object")return {kind:"uncertain",reason:"malformed_expo_response"};
 if(Array.isArray(body.errors)&&body.errors.length){
  const code=String(body.errors[0]?.code??"expo_request_error");
  if(retryableExpoErrors.has(code))return {kind:"temporary",reason:code};
  return {kind:"rejected",reason:code,details:{error:body.errors[0]?.code??null}};
 }
 const tickets=Array.isArray(body.data)?body.data:body.data&&typeof body.data==="object"?[body.data]:null;
 if(!tickets||tickets.length!==1)return {kind:"uncertain",reason:"malformed_expo_response"};
 const result=tickets[0];
 if(!result||typeof result!=="object")return {kind:"uncertain",reason:"malformed_expo_response"};
 const providerError=typeof result.details?.error==="string"?result.details.error:null;
 if(result.status==="ok"){
  if(typeof result.id!=="string"||!result.id.trim())return {kind:"uncertain",reason:"invalid_ticket_identifier"};
  return {kind:"accepted",ticketId:result.id};
 }
 if(providerError==="DeviceNotRegistered")return {kind:"invalid_token",reason:providerError};
 if(providerError==="MessageRateExceeded")return {kind:"temporary",reason:providerError};
 if(result.status==="error")return {kind:"rejected",reason:providerError??"expo_ticket_error",details:{status:result.status,error:providerError??null}};
 return {kind:"uncertain",reason:"malformed_expo_response"};
}
