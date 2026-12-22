import test from "node:test";
import assert from "node:assert/strict";
import type {Workspace} from "@servonas/shared";
import {dashboardDestination} from "../apps/mobile/lib/dashboardLaunch";
import {NavigationState} from "../apps/mobile/lib/navigation-state";

const owner:Workspace={id:"office",displayName:"Office",membershipRole:"owner",technicianEligible:false,availableCapabilities:["operational_dashboard"]};
const technician:Workspace={id:"field",displayName:"Field",membershipRole:"staff",technicianEligible:true,availableCapabilities:["assigned_jobs_read"]};
const dual:Workspace={id:"dual",displayName:"Dual",membershipRole:"manager",technicianEligible:true,availableCapabilities:["operational_dashboard","assigned_jobs_read"]};
const base={path:"/",account:"user",checkedAccount:"user",phase:"ready",section:undefined};

test("authorized office and actual technician land on their respective dashboards",()=>{
 assert.equal(dashboardDestination({...base,workspace:owner,experience:"office"})?.pathname,"/office/[businessId]");
 assert.equal(dashboardDestination({...base,workspace:technician,experience:"technician"})?.pathname,"/technician/[businessId]");
 assert.equal(dashboardDestination({...base,workspace:owner,experience:"technician"}),null);
 assert.equal(dashboardDestination({...base,workspace:technician,experience:"office"}),null);
});
test("settings, deep links, expired sessions and unverified restoration never redirect",()=>{
 const state={...base,workspace:dual,experience:"technician" as const};
 for(const override of [{path:"/message-notification"},{path:"/booking-notification"},{section:"more"},
  {phase:"restoring"},{phase:"signed-out"},{phase:"error"},{account:null},{checkedAccount:"other"}])
  assert.equal(dashboardDestination({...state,...override}),null);
 assert.equal(dashboardDestination(state)?.pathname,"/technician/[businessId]");
});
test("cold restores retain last authorized experience and require selection for revoked workspaces",async()=>{
 let saved={workspace:"dual" as string|null,experience:"technician" as string|null};
 let workspaces=[owner,technician,dual];
 const nav=new NavigationState({authorize:async()=>({user:{id:"user"},workspaces}),read:async()=>saved,
  write:async s=>{saved={workspace:s.workspaceId,experience:s.experience};},reset:()=>{}});
 await nav.session("user");assert.equal(nav.getSnapshot().experience,"technician");
 assert.equal(await nav.select("dual"),true);assert.equal(nav.getSnapshot().experience,"technician");
 await nav.session(null);await nav.session("user");assert.equal(nav.getSnapshot().workspaceId,"dual");
 workspaces=[owner,technician];await nav.session("user");
 assert.equal(nav.getSnapshot().workspaceId,null);assert.equal(saved.workspace,"dual");
 assert.equal(await nav.select("field","technician"),true);
 await nav.session("user");assert.equal(nav.getSnapshot().experience,"technician");
});
test("first-time multiple memberships require selection and revoked experience cannot launch",async()=>{
 let saved={workspace:null as string|null,experience:null as string|null};
 const nav=new NavigationState({authorize:async()=>({user:{id:"user"},workspaces:[owner,technician]}),
  read:async()=>saved,write:async s=>{saved={workspace:s.workspaceId,experience:s.experience};},reset:()=>{}});
 await nav.session("user");assert.equal(nav.getSnapshot().workspaceId,null);
 saved={workspace:"office",experience:"technician"};await nav.session("user");
 assert.equal(nav.getSnapshot().workspaceId,"office");assert.equal(nav.getSnapshot().experience,null);
 assert.equal(await nav.select("office","office"),true);
});

test("foreground revalidation preserves valid selections and clears revoked access",async()=>{
 let workspaces=[owner,technician],resets=0;
 const nav=new NavigationState({authorize:async()=>({user:{id:"user"},workspaces}),
  read:async()=>({workspace:"field",experience:"technician"}),write:async()=>{},reset:()=>{resets++;}});
 await nav.session("user");const initial=resets;
 await nav.revalidate();
 assert.equal(nav.getSnapshot().workspaceId,"field");
 assert.equal(nav.getSnapshot().experience,"technician");assert.equal(resets,initial);
 workspaces=[owner];await nav.revalidate();
 assert.equal(nav.getSnapshot().workspaceId,null);assert.equal(nav.getSnapshot().experience,null);
 assert.equal(resets,initial+1);
});

test("offline foreground verification blocks access without clearing drafts and can retry",async()=>{
 let offline=false,resets=0;
 const nav=new NavigationState({authorize:async()=>{
  if(offline)throw Error("offline");
  return {user:{id:"user"},workspaces:[owner]};
 },read:async()=>({workspace:"office",experience:"office"}),write:async()=>{},reset:()=>{resets++;}});
 await nav.session("user");const initial=resets;
 offline=true;await nav.revalidate();
 assert.equal(nav.getSnapshot().phase,"error");assert.equal(resets,initial);
 assert.equal(dashboardDestination({...base,phase:nav.getSnapshot().phase,workspace:owner,experience:"office"}),null);
 offline=false;await nav.revalidate();
 assert.equal(nav.getSnapshot().phase,"ready");assert.equal(nav.getSnapshot().workspaceId,"office");
 assert.equal(resets,initial);
});
