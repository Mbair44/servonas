import test from "node:test";
import assert from "node:assert/strict";
import {usageNotice,readinessTasks} from "../lib/pricing/dashboardReadiness";
import {subscriptionAccessState} from "../lib/pricing/subscriptionAccessState";
import {shouldApplySubscriptionEvent} from "../lib/pricing/subscriptionEventOrdering";

test("Starter thresholds from zero through eleven",()=>{
 for(let i=0;i<=11;i++){
  const notice=usageNotice(i);
  if(i<8)assert.equal(notice,null);
  else {assert.equal(notice?.remaining,Math.max(0,10-i));assert.equal(notice?.level,i===8?"near":i===9?"one":"reached");}
 }
});
test("checklist uses authoritative status and excludes unselected goals",()=>{
 const tasks=readinessTasks("alpha",{goals:["inventory","payments"],task_states:{inventory:"opened",payments:"deferred"}},{business:false,inventory:false,payments:null});
 assert.deepEqual(tasks.map(t=>t.id),["business","inventory","payments"]);
 assert.equal(tasks[1].complete,false);assert.equal(tasks[2].complete,null);assert.equal(tasks[2].deferred,true);
 assert.equal(readinessTasks("alpha",{goals:[],task_states:{}},{}).length,0);
});
test("existing subscription lifecycle policy handles failed and canceled states",()=>{
 const now=new Date("2026-12-20T00:00:00Z");
 assert.equal(subscriptionAccessState("trialing",now).active,true);
 assert.equal(subscriptionAccessState("active",now).active,true);
 assert.equal(subscriptionAccessState("past_due",now).grace,true);
 assert.equal(subscriptionAccessState("canceled",now).active,false);
 assert.equal(subscriptionAccessState("incomplete",now).grace,false);
 assert.equal(shouldApplySubscriptionEvent("2026-12-20T00:00:00Z","2026-12-19T00:00:00Z"),false);
});
