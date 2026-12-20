import test from "node:test";
import assert from "node:assert/strict";
import {defaultReminderHours,reminderHours,dueStage,reminderGoals,resumePath,unsubscribeToken,verifyUnsubscribe,reminderEmail} from "../lib/onboardingSupport/reminders";
import {helpArticles,helpPath,isHelpTopic,recoveryMessages} from "../lib/onboardingSupport/help";
import {entitlementCatalog} from "../lib/entitlements/catalog";
const business="11111111-1111-4111-8111-111111111111",user="22222222-2222-4222-8222-222222222222",secret="test-secret";
test("cadence validates configuration and selects only the latest due stage",()=>{
 assert.deepEqual(reminderHours("72,24,168,336"),defaultReminderHours);
 assert.deepEqual(reminderHours("12,48,120,240"),[12,48,120,240]);
 for(const [hours,stage] of [[0,0],[24,1],[72,2],[168,3],[336,4],[500,4]])assert.equal(dueStage(0,hours*3600000),stage);
});
test("only incomplete selected nondeferred goals enter messages",()=>{
 const goals=reminderGoals(["inventory","payments","website","bookings"],{payments:"deferred"},{inventory:false,payments:false,website:true,bookings:null});
 assert.deepEqual(goals,["inventory"]);
 const email=reminderEmail(goals,"https://example.test/app/a/setup","https://example.test/unsubscribe");
 assert.match(email.text,/Manage rental inventory/);assert.doesNotMatch(email.text,/credit card/);
});
test("unsubscribe tokens expire and cannot be forged; resume is a protected local route",()=>{
 const token=unsubscribeToken(business,user,secret,1000);
 assert.deepEqual(verifyUnsubscribe(token,secret,999),[business,user]);
 assert.equal(verifyUnsubscribe(token,secret,1000),null);assert.equal(verifyUnsubscribe(token,"wrong",0),null);
 assert.equal(verifyUnsubscribe(token+"x",secret,0),null);
 assert.equal(resumePath("alpha-rentals"),"/app/alpha-rentals/setup");
 assert.throws(()=>resumePath("//evil.test"));
});
test("help routes are allowlisted and cover recovery and plan permissions",()=>{
 for(const key of Object.keys(helpArticles))assert.equal(isHelpTopic(key),true);
 assert.equal(isHelpTopic("../../private"),false);
 assert.equal(helpPath("payments","../bad"),"/help/payments");
 assert.equal(helpPath("billing","alpha"),"/help/billing?workspace=alpha");
 assert.ok(recoveryMessages.permissions);assert.equal(entitlementCatalog.starter.limits.manual_bookings_per_billing_cycle,10);
});

test("mock delivery honors disabled, deferred, completed and duplicate claims",async()=>{
 const {processOnboardingReminders}=await import("../lib/onboardingSupport/delivery");
 const env={...process.env};
 Object.assign(process.env,{ONBOARDING_REMINDERS_ENABLED:"true",ONBOARDING_REMINDER_SIGNING_SECRET:"s".repeat(32),RESEND_API_KEY:"mock",EMAIL_FROM:"test@example.test",NEXT_PUBLIC_SITE_URL:"https://example.test"});
 const row={business_id:business,user_id:user,email:"owner@example.test",slug:"alpha",stage:1,goals:["inventory","payments"],task_states:{payments:"deferred"}};
 let claimed=false,calls=0;const states:string[]=[];
 const db={rpc:async(name:string)=>name==="due_onboarding_reminders"?{data:[row]}:{data:!claimed&&(claimed=true)},
  from:(table:string)=>table==="businesses"?{select(){return this},eq(){return this},maybeSingle:async()=>({data:{}})}:
   {update(v:{state:string}){states.push(v.state);return this},eq(){return this},then(resolve:(x:unknown)=>void){resolve({})}}
 } as never;
 const send=(async(_url:unknown,options:RequestInit)=>{
  calls++;const body=JSON.parse(String(options.body));assert.match(body.text,/onboarding-reminders\/resume\/alpha/);assert.doesNotMatch(body.text,/credit card/);
  return {ok:true,json:async()=>({id:"mock-id"})} as Response;
 }) as typeof fetch;
 try{
  const status=async()=>({inventory:false,payments:false}) as never;
  await processOnboardingReminders(db,send,status);await processOnboardingReminders(db,send,status);
  assert.equal(calls,1);assert.deepEqual(states,["sent"]);
  process.env.ONBOARDING_REMINDERS_ENABLED="false";
  assert.equal((await processOnboardingReminders(db,send,status)).enabled,false);assert.equal(calls,1);
 }finally{for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});
