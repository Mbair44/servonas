import test from "node:test";
import assert from "node:assert/strict";
import {sendExpoPush,sendExpoIncomingMessagePush} from "../lib/mobilePush/expoPush";
import {formatBookingPush} from "../lib/bookingPush/format";
import {classifyExpoReceipt} from "../lib/mobilePush/expoReceipts";
import {runCombinedMobilePushWorker} from "../lib/mobilePush/runCombinedWorker";
const token="ExpoPushToken[abcdefghijklmnopqrst]";
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status});
const context={businessId:"business",bookingId:"booking",serviceJobId:null,financial:true,privacy:false,
 snapshot:{businessName:"Example",customerName:"Jessica Smith",bookingReference:156,eventDate:"2026-12-27",items:[{name:"Castle"}],totalCents:23285,currency:"USD"}};
test("single and array tickets retain IDs and incoming data stays compatible",async()=>{
 for(const data of [{status:"ok",id:"ticket"},[{status:"ok",id:"ticket"}]]){
  let sent:any;
  const result=await sendExpoIncomingMessagePush({token,businessId:"b",messageId:"m",conversationKey:null,recipientUserId:"user-a"},(async(_url,init)=>{sent=JSON.parse(String(init?.body));return response({data});}) as typeof fetch);
  assert.deepEqual(result,{kind:"accepted",ticketId:"ticket"});
  assert.deepEqual(sent.data,{businessId:"b",messageId:"m",conversationKey:null,recipientUserId:"user-a"});
 }
});
test("provider failure classification and ambiguous outcomes",async()=>{
 const send=(body:unknown,status=200)=>sendExpoPush({token,title:"t",body:"b",data:{}},(async()=>response(body,status)) as typeof fetch);
 assert.equal((await send({data:{status:"ok"}})).kind,"uncertain");
 assert.equal((await send({},503)).kind,"uncertain");
 assert.equal((await send({},429)).kind,"temporary");
 assert.equal((await send({data:{status:"error",details:{error:"DeviceNotRegistered"}}})).kind,"invalid_token");
 assert.equal((await send({data:{status:"error",details:{error:"InvalidCredentials"}}})).kind,"rejected");
 assert.equal((await send({data:{status:"error",details:{error:"MessageRateExceeded"}}})).kind,"temporary");
});
test("financial and privacy formatting never leaks restricted details",()=>{
 const owner=formatBookingPush(context);
 assert.equal(owner.body,"New activity. Open Servonas to view.");
 for(const options of [{financial:false},{privacy:true},{snapshot:{...context.snapshot,notificationType:"booking_payment_received" as const,amountCents:12345}}]){
  const push=formatBookingPush({...context,...options});
  assert.doesNotMatch(JSON.stringify(push),/Jessica|Castle|232|12345|Total|\$/);
 }
 assert.deepEqual(owner.data,{type:"booking_confirmed",version:1,businessId:"business",bookingId:"booking"});
});
test("package, mixed and service summaries use canonical identities",()=>{
 const mixed=formatBookingPush({...context,snapshot:{...context.snapshot,package:{packages:[{name:"Party Package"}]},items:[{name:"Table"}]}});
 assert.doesNotMatch(mixed.body,/Party Package|Table/);
 const service=formatBookingPush({...context,bookingId:null,serviceJobId:"abcdef123456",snapshot:{...context.snapshot,items:[],serviceName:"Cleaning"}});
 assert.doesNotMatch(service.body,/Cleaning/);
 assert.deepEqual(service.data,{type:"booking_confirmed",version:1,businessId:"business",serviceJobId:"abcdef123456"});
});
test("receipt classifications and message dispatch isolation",async()=>{
 assert.equal(classifyExpoReceipt("id",{data:{id:{status:"ok"}}}).kind,"confirmed");
 assert.deepEqual(classifyExpoReceipt("id",{data:{id:{status:"error",details:{error:"DeviceNotRegistered"}}}}),{kind:"permanent_failure",reason:"invalid_device"});
 let ran=false;
 const result=await runCombinedMobilePushWorker(async()=>{throw Error("receipt");},async()=>{ran=true;return {accepted:1};});
 assert.equal(ran,true);assert.equal(result.accepted,1);
});
test("booking worker persists tickets and schedules bounded retries with mocked Expo",async()=>{
 const {dispatchBookingPushes,reconcileBookingPushReceipts}=await import("../lib/bookingPush/worker");
 const calls:{name:string;args:any}[]=[];
 const db={from:()=>{const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{user_id:"user-a"}})};return q;},rpc:async(name:string,args:any)=>{
  calls.push({name,args});
  if(name==="expand_booking_push")return {data:1};
  if(name==="claim_booking_push")return {data:args.p_receipts?[{id:"a",ticket_id:"ticket",receipt_attempts:1}]:[{id:"a",attempts:0},{id:"b",attempts:3}]};
  if(name==="begin_booking_push")return {data:{...context,token,registrationId:"r",registrationUpdatedAt:"2026-01-01T00:00:00Z"}};
  return {data:true};
 }};
 let sent=0;
 const request=(async()=>response({data:++sent===1?{status:"ok",id:"ticket"}:{status:"error",details:{error:"MessageRateExceeded"}}})) as typeof fetch;
 await dispatchBookingPushes(db,request);
 const finished=calls.filter(c=>c.name==="finish_booking_push");
 assert.equal(finished[0].args.p_ticket,"ticket");
 assert.equal(finished[1].args.p_status,"retryable");
 assert.ok(Date.parse(finished[1].args.p_next)>Date.now());
 await reconcileBookingPushReceipts(db,(async()=>response({data:{ticket:{status:"ok"}}})) as typeof fetch);
 assert.equal(calls.find(c=>c.name==="finish_booking_receipt")?.args.p_status,"confirmed");
});
