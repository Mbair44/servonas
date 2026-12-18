export type ExpoPushResult={kind:"accepted";ticketId?:string}|{kind:"invalid_token";reason:string}|{kind:"temporary";reason:string}|{kind:"rejected";reason:string;details:Record<string,unknown>}|{kind:"uncertain";reason:string};
type FetchLike=typeof fetch;
export async function sendExpoPush(input:{token:string;title:string;body?:string;data:Record<string,unknown>},request:FetchLike=fetch):Promise<ExpoPushResult>{
 if(!/^ExponentPushToken\[[^\]]+\]$|^ExpoPushToken\[[^\]]+\]$/.test(input.token))return {kind:"invalid_token",reason:"invalid_token_format"};
 let response:Response;const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45_000);try{response=await request("https://exp.host/--/api/v2/push/send",{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({to:input.token,title:input.title,body:input.body||"Servonas notification",sound:"default",data:input.data}),signal:controller.signal});}catch{return {kind:"uncertain",reason:"request_failed"};}finally{clearTimeout(timeout);}
 // A timeout or 5xx may have been accepted upstream despite the missing receipt.
 // Expo has no idempotency key, so those become terminally uncertain; only 429 is
 // retried because it explicitly says no delivery was accepted.
 if(response.status>=500)return {kind:"uncertain",reason:`http_${response.status}`};
 if(response.status===429)return {kind:"temporary",reason:"http_429"};
 if(!response.ok)return {kind:"uncertain",reason:`http_${response.status}`};
 type Ticket={status?:string;id?:string;details?:{error?:string}};
 const body=await response.json().catch(()=>null) as {data?:Ticket|Ticket[]}|null;
 const result=Array.isArray(body?.data)?body.data[0]:body?.data;
 if(result?.status==="ok")return {kind:"accepted",ticketId:result.id};
 const providerError=result?.details?.error;
 if(providerError==="DeviceNotRegistered")return {kind:"invalid_token",reason:providerError};
 if(providerError==="MessageRateExceeded")return {kind:"temporary",reason:providerError};
 if(result?.status==="error")return {kind:"rejected",reason:providerError??"expo_ticket_error",details:{status:result.status,error:providerError??null}};
 return {kind:"uncertain",reason:"malformed_expo_response"};
}

export function sendExpoIncomingMessagePush(input:{token:string;businessId:string;messageId:string;conversationKey:string|null;title:string;body?:string},request:FetchLike=fetch){
 return sendExpoPush({token:input.token,title:input.title,body:input.body||"New customer text message",data:{businessId:input.businessId,messageId:input.messageId,conversationKey:input.conversationKey}},request);
}
