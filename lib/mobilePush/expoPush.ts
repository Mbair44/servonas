import {androidBookingChannel} from "../../packages/shared/src/mobilePushPresentation";
export type ExpoPushResult={kind:"accepted";ticketId:string}|{kind:"invalid_token";reason:string}|{kind:"temporary";reason:string}|{kind:"rejected";reason:string;details:Record<string,unknown>}|{kind:"uncertain";reason:string};
type FetchLike=typeof fetch;
export async function sendExpoPush(input:{token:string;title:string;body:string;data:Record<string,unknown>},request:FetchLike=fetch,timeoutMs=45_000):Promise<ExpoPushResult>{
 if(!/^(Exponent|Expo)PushToken\[[^\]]+\]$/.test(input.token))return {kind:"invalid_token",reason:"invalid_token_format"};
 const channelId=androidBookingChannel(input.data);
 let response:Response;const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),timeoutMs);
 try{
  response=await request("https://exp.host/--/api/v2/push/send",{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({to:input.token,title:input.title,body:input.body,sound:"default",...(channelId?{channelId}:{}),data:input.data}),signal:controller.signal});
  if(response.status>=500)return {kind:"uncertain",reason:`http_${response.status}`};
  if(response.status===429)return {kind:"temporary",reason:"http_429"};
  if(!response.ok)return {kind:"uncertain",reason:`http_${response.status}`};
  const body=await response.json().catch(()=>null) as {data?:unknown}|null;
  const result=(Array.isArray(body?.data)?body.data[0]:body?.data) as {status?:string;id?:unknown;details?:{error?:string}}|null;
  if(result?.status==="ok"&&typeof result.id==="string"&&result.id.trim())return {kind:"accepted",ticketId:result.id};
  const providerError=result?.details?.error;
  if(providerError==="DeviceNotRegistered")return {kind:"invalid_token",reason:providerError};
  if(providerError==="MessageRateExceeded")return {kind:"temporary",reason:providerError};
  if(result?.status==="error")return {kind:"rejected",reason:providerError??"expo_ticket_error",details:{status:result.status,error:providerError??null}};
  return {kind:"uncertain",reason:"malformed_expo_response"};
 }catch{return {kind:"uncertain",reason:"request_failed"};}finally{clearTimeout(timeout);}
}
export function sendExpoIncomingMessagePush(input:{token:string;businessId:string;messageId:string;conversationKey:string|null;title:string;body:string},request:FetchLike=fetch){
 return sendExpoPush({...input,data:{businessId:input.businessId,messageId:input.messageId,conversationKey:input.conversationKey}},request);
}
