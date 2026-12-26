import test from "node:test";
import assert from "node:assert/strict";
import {androidBookingChannel,androidBookingChannelId,foregroundPushBehavior} from "../packages/shared/src/mobilePushPresentation";
import {formatBookingPush} from "../lib/bookingPush/format";
import {dispatchBookingPushes} from "../lib/bookingPush/worker";
import {sendExpoPush} from "../lib/mobilePush/expoPush";

test("Jira 171 booking payload routes through the actual dispatcher to the Android booking channel",async()=>{
 const calls:string[]=[];
 let payload:any;
 const db={rpc:async(name:string,args:any)=>{
  calls.push(name);
  const data=name==="expand_booking_push"?1:name==="claim_booking_push"?[{id:"test",attempts:0}]:name==="begin_booking_push"?{
   token:"ExpoPushToken[test]",registrationId:"test",registrationUpdatedAt:"2026-01-01",businessId:"test-business",bookingId:"test-booking",serviceJobId:null,snapshot:{businessName:"Test"},financial:false,privacy:true
  }:null;
  if(name==="finish_booking_push")assert.equal(args.p_status,"accepted");
  return {data,error:null};
 }};
 const request=async (_url:any,options:any)=>{payload=JSON.parse(options.body);return new Response(JSON.stringify({data:{status:"ok",id:"test-ticket"}}));};
 const result=await dispatchBookingPushes(db,request as typeof fetch);
 assert.equal(result.submitted,1);
 assert.deepEqual(calls,["expand_booking_push","claim_booking_push","begin_booking_push","finish_booking_push"]);
 assert.equal(payload.channelId,androidBookingChannelId);
 assert.equal(payload.data.type,"booking_confirmed");
 assert.equal(foregroundPushBehavior("android",payload.data).shouldPlaySound,true);
 assert.equal(foregroundPushBehavior("ios",payload.data).shouldPlaySound,false);
});

test("ordinary and unimplemented assignment events do not use the booking channel",async()=>{
 assert.equal(androidBookingChannel({type:"technician_assigned"}),undefined);
 assert.equal(foregroundPushBehavior("android",{type:"technician_assigned"}).shouldPlaySound,false);
 assert.equal(foregroundPushBehavior("android",{type:"message"}).shouldPlaySound,false);
 let payload:any;
 await sendExpoPush({token:"ExpoPushToken[test]",title:"Test",body:"Test",data:{type:"message"}},(async(_url:any,options:any)=>{
  payload=JSON.parse(options.body);return new Response(JSON.stringify({data:{status:"ok",id:"test"}}));
 }) as typeof fetch);
 assert.equal(payload.channelId,undefined);
});

test("payment notices retain booking navigation without using the urgent booking channel",()=>{
 const notice=formatBookingPush({businessId:"test",bookingId:"booking",serviceJobId:null,snapshot:{notificationType:"booking_payment_received"},financial:false,privacy:true});
 assert.equal(notice.data.type,"booking_confirmed");
 assert.equal(androidBookingChannel(notice.data),undefined);
 assert.equal(foregroundPushBehavior("android",notice.data).shouldPlaySound,false);
});
