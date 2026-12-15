import test from "node:test";
import assert from "node:assert/strict";
import {canReplyToMobileConversation} from "../lib/mobileConversationAccess.ts";

const key="customer:dc9e381f-27fe-4234-9c91-82f619cc5c86";
test("office roles can reply even when also technicians",async()=>{
 for(const role of ["owner","admin","manager"]){
  assert.equal(await canReplyToMobileConversation(role,"tech",key,async()=>{throw new Error("Unexpected assignment check");}),true);
 }
});
test("technician replies require an active customer assignment",async()=>{
 let calls=0;
 const assigned=async(tech:string,customer:string)=>{calls++;assert.equal(tech,"tech");assert.equal(customer,key.slice(9));return true;};
 assert.equal(await canReplyToMobileConversation("staff","tech",key,assigned),true);
 assert.equal(calls,1);
 assert.equal(await canReplyToMobileConversation("staff","tech",key,async()=>false),false);
 assert.equal(await canReplyToMobileConversation("staff",undefined,key,assigned),false);
 assert.equal(await canReplyToMobileConversation("staff","tech","phone:+16025550123",assigned),false);
 assert.equal(calls,1);
});
