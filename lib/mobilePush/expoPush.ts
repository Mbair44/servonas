export type ExpoPushResult={kind:"accepted"}|{kind:"invalid_token";reason:string}|{kind:"temporary";reason:string}|{kind:"rejected";reason:string;details:Record<string,unknown>}|{kind:"uncertain";reason:string};
type FetchLike=typeof fetch;
export async function sendExpoIncomingMessagePush(input:{token:string;businessId:string;messageId:string;conversationKey:string|null;title:string},request:FetchLike=fetch):Promise<ExpoPushResult>{
 if(!/^ExponentPushToken\[[^\]]+\]$|^ExpoPushToken\[[^\]]+\]$/.test(input.token))return {kind:"invalid_token",reason:"invalid_token_format"};
 let response:Response;const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45_000);try{response=await request("https://exp.host/--/api/v2/push/send",{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({to:input.token,title:input.title,body:"New customer text message",sound:"default",data:{businessId:input.businessId,messageId:input.messageId,conversationKey:input.conversationKey}}),signal:controller.signal});}catch{return {kind:"uncertain",reason:"request_failed"};}finally{clearTimeout(timeout);}
 // A timeout or 5xx may have been accepted upstream despite the missing receipt.
 // Expo has no idempotency key, so those become terminally uncertain; only 429 is
 // retried because it explicitly says no delivery was accepted.
 if(response.status>=500)return {kind:"uncertain",reason:`http_${response.status}`};
 if(response.status===429)return {kind:"temporary",reason:"http_429"};
 if(!response.ok)return {kind:"uncertain",reason:`http_${response.status}`};
 const body=await response.json().catch(()=>null) as {data?:ExpoPushTicket|ExpoPushTicket[]}|null;
 const result=Array.isArray(body?.data)?body.data[0]:body?.data;
 if(result?.status==="ok"){
  if(typeof result.id!=="string"||result.id.length===0)return {kind:"uncertain",reason:"missing_expo_ticket_id"};
  return {kind:"accepted"};
 }
 const providerError=result?.details?.error;
 if(providerError==="DeviceNotRegistered"||providerError==="InvalidCredentials")return {kind:"invalid_token",reason:providerError};
 if(providerError==="MessageRateExceeded")return {kind:"temporary",reason:providerError};
 if(result?.status==="error")return {kind:"rejected",reason:providerError??"expo_ticket_error",details:{status:result.status,error:providerError??null}};
 return {kind:"uncertain",reason:"malformed_expo_response"};
}

type ExpoPushTicket={status?:string;id?:unknown;details?:{error?:string}};
