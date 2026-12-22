import {mobileConversationListResponseSchema,mobileConversationMessagesResponseSchema,sendConversationMessageResponseSchema,
 prepareConversationAttachmentResponseSchema,type SendConversationMessageRequest,type PrepareConversationAttachmentRequest} from "@servonas/shared";
import {supabase} from "./supabase";
import {MobileApiError} from "./api";

const base=process.env.EXPO_PUBLIC_API_BASE_URL?.replace(/\/$/,"");
const root=(businessId:string)=>`/api/v1/mobile/businesses/${encodeURIComponent(businessId)}`;
async function request<T>(path:string,schema:{parse:(v:unknown)=>{data:T}},input?:unknown,signal?:AbortSignal):Promise<T>{
 const {data:{session}}=await supabase.auth.getSession();
 if(!base||!session)throw new MobileApiError(401,"Your session has expired.");
 let response:Response;
 try{response=await fetch(base+path,{method:input===undefined?"GET":"POST",headers:{Authorization:`Bearer ${session.access_token}`,"content-type":"application/json"},body:input===undefined?undefined:JSON.stringify(input),signal,cache:"no-store"});}
 catch{throw new MobileApiError(0,input===undefined?"Network unavailable.":"Submission could not be confirmed. Refresh before sending again.");}
 const body=await response.json().catch(()=>null);
 if(!response.ok)throw new MobileApiError(response.status,body?.error?.message??"Request failed.");
 try{return schema.parse(body).data;}catch{throw new MobileApiError(0,"The response could not be confirmed. Refresh before sending again.");}
}
const dataSchema=<T>(validate:(v:unknown)=>v is T)=>({parse:(v:unknown)=>{
 const data=(v as {data?:unknown})?.data;if(!validate(data))throw Error("Invalid response");return {data};
}});
export function messageInbox(id:string,q:string,unread:boolean,cursor?:string,signal?:AbortSignal){
 const p=new URLSearchParams({limit:"25",q,unread:String(unread)});if(cursor)p.set("cursor",cursor);
 return request(root(id)+"/conversations?"+p,mobileConversationListResponseSchema,undefined,signal);
}
export function messageHistory(id:string,key:string,cursor?:string,signal?:AbortSignal){
 return request(root(id)+`/conversations/${encodeURIComponent(key)}/messages?limit=50${cursor?"&cursor="+encodeURIComponent(cursor):""}`,mobileConversationMessagesResponseSchema,undefined,signal);
}
export function unreadConversations(id:string,signal?:AbortSignal){
 return request(root(id)+"/conversations/unread-count",dataSchema((v):v is {count:number}=>typeof (v as any)?.count==="number"&&Number.isSafeInteger((v as any).count)&&(v as any).count>=0),undefined,signal);
}
export function readConversation(id:string,key:string){
 return request(root(id)+`/conversations/${encodeURIComponent(key)}/read`,dataSchema((v):v is {markedCount:number}=>typeof (v as any)?.markedCount==="number"),{});
}
export function sendOfficeMessage(id:string,key:string,input:SendConversationMessageRequest){
 return request(root(id)+`/conversations/${encodeURIComponent(key)}/messages`,sendConversationMessageResponseSchema,input);
}
export function sendNewMessage(id:string,customerId:string,phone:string,message:SendConversationMessageRequest){
 return request(root(id)+"/conversations/new",sendConversationMessageResponseSchema,{customerId,phone,message});
}
export function sendJobCustomerMessage(id:string,jobId:string,input:SendConversationMessageRequest){
 return request(root(id)+`/jobs/${encodeURIComponent(jobId)}/customer-message`,sendConversationMessageResponseSchema,input);
}
export function prepareMessagePhoto(id:string,input:PrepareConversationAttachmentRequest,jobId?:string){
 return request(root(id)+(jobId?`/jobs/${encodeURIComponent(jobId)}/customer-message/attachments`:"/conversation-attachments"),prepareConversationAttachmentResponseSchema,input);
}
export async function messageMediaSource(id:string,attachmentId:string){
 const {data:{session}}=await supabase.auth.getSession();if(!base||!session)throw new Error("Session expired.");
 return {uri:base+root(id)+`/conversation-media/${encodeURIComponent(attachmentId)}`,headers:{Authorization:`Bearer ${session.access_token}`},cache:"reload" as const};
}
export function relatedBookings(id:string,customerId:string,signal?:AbortSignal){
 return request(root(id)+`/conversations/customer-bookings?customerId=${encodeURIComponent(customerId)}`,
 dataSchema((v):v is {items:{id:string;number:number}[]}=>Array.isArray((v as any)?.items)&&(v as any).items.every((x:any)=>typeof x.id==="string"&&typeof x.number==="number")),undefined,signal);
}
