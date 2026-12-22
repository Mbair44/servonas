import test from "node:test";
import assert from "node:assert/strict";
import {sendExpoIncomingMessagePush} from "../lib/mobilePush/expoPush.ts";
import {parseMessageTarget,isMessageRecipient} from "../apps/mobile/lib/messageTarget.ts";

test("OS preview contains no customer content and tap is bound to the recipient",async()=>{
 const target={businessId:"tenant-a",conversationKey:"customer:00000000-0000-0000-0000-000000000001",recipientUserId:"user-a"};
 let payload:any;
 await sendExpoIncomingMessagePush({token:"ExponentPushToken[synthetic-token]",messageId:"message",...target},
  async(_url,options)=>{payload=JSON.parse(String(options?.body));return Response.json({data:{status:"ok",id:"ticket"}});});
 assert.equal(payload.title,"Servonas");
 assert.equal(payload.body,"New activity. Open Servonas to view.");
 assert.equal(payload.data.recipientUserId,"user-a");
 const parsed=parseMessageTarget(payload.data)!;
 assert.equal(isMessageRecipient(parsed,"user-a"),true);
 assert.equal(isMessageRecipient(parsed,"user-b"),false);
 assert.equal(isMessageRecipient(parsed,null),false);
 assert.equal(parseMessageTarget({...target,recipientUserId:undefined}),null);
});

test("dispatch drops a registration revoked during handoff before sending",async()=>{
 const {dispatchInboundMessagePushes}=await import("../lib/mobilePush/dispatcher");
 let active=true,sends=0;
 const completed:any[]=[];
 const db={
  async rpc(name:string,args:any){
   if(name==="claim_inbound_message_push_outbox")return {data:[{id:"outbox",business_id:"tenant",message_id:"message",device_registration_id:"device"}]};
   if(name==="begin_inbound_message_push_submission"){active=false;return {data:true};}
   if(name==="complete_inbound_message_push_submission"){completed.push(args);return {data:true};}
   return {data:0};
  },
  from(table:string){
   const filters:Record<string,unknown>={};
   const q={
    select:()=>q,eq:(key:string,value:unknown)=>{filters[key]=value;return q;},in:()=>q,
    async maybeSingle(){
     if(table==="customer_messages")return {data:{id:"message",direction:"inbound",customer_id:null}};
     if(table==="businesses")return {data:{name:"Synthetic"}};
     if(table==="employees")return {data:{id:"employee",is_active:true}};
     if(table==="business_members")return {data:{role:"manager"}};
     if(table==="employee_mobile_notification_preferences")return {data:{receive_incoming_text_notifications:true}};
     if(table==="mobile_device_registrations"){
      if(filters.is_active===true&&!active)return {data:null};
      return {data:{id:"device",user_id:"user-a",expo_push_token:"ExponentPushToken[synthetic-token]",installation_id:"installation",is_active:active,updated_at:"version"}};
     }
     throw Error(table);
    }
   };
   return q;
  }
 };
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async()=>{sends++;throw Error("Unexpected provider call");};
  const result=await dispatchInboundMessagePushes(db);
  assert.equal(sends,0);assert.equal(result.skipped,1);
  assert.equal(completed[0].p_extra.provider_outcome.reason,"device_changed");
 }finally{globalThis.fetch=original;}
});
