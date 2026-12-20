import test from "node:test";
import assert from "node:assert/strict";
import type {Workspace} from "@servonas/shared";
import {palettes,parseAppearance,resolveAppearance,tokens} from "../apps/mobile/lib/theme";
import {appearanceKey,createAppearanceStore} from "../apps/mobile/lib/appearanceStore";
import {activeDestination,canMessage,destinations,destinationRoute,resolveTabAccess} from "../apps/mobile/lib/destinations";
import {parseMessageTarget} from "../apps/mobile/lib/messageTarget";
import {tenantQueryKey,clearForWorkspaceChange} from "../apps/mobile/lib/queryState";
import {bookingPendingAccountAllowed,parseBookingNotification,bookingDestination} from "../packages/shared/src/bookingNotification";

const owner:Workspace={id:"office",displayName:"Office",membershipRole:"owner",technicianEligible:false,availableCapabilities:["operational_dashboard","financial_dashboard"]};
const manager:Workspace={...owner,id:"manager",membershipRole:"manager",availableCapabilities:["operational_dashboard"]};
const field:Workspace={id:"field",displayName:"Field",membershipRole:"staff",technicianEligible:true,availableCapabilities:["assigned_jobs_read"]};
const dual:Workspace={...owner,id:"dual",technicianEligible:true};

test("system follows appearance changes and explicit choices override them",()=>{
 assert.equal(parseAppearance(null),"system");assert.equal(parseAppearance("invalid"),"system");
 assert.equal(resolveAppearance("system","light"),"light");assert.equal(resolveAppearance("system","dark"),"dark");
 assert.equal(resolveAppearance("system",null),"light");assert.equal(resolveAppearance("light","dark"),"light");
 assert.equal(resolveAppearance("dark","light"),"dark");assert.notEqual(palettes.light.background,palettes.dark.background);
 assert.ok(tokens.target.min>=48);
});
test("appearance persists and serializes rapid changes",async()=>{
 const data=new Map<string,string>();
 const store=createAppearanceStore({getItemAsync:async k=>data.get(k)??null,setItemAsync:async(k,v)=>{data.set(k,v);}});
 assert.equal(await store.read(),"system");
 await Promise.all([store.write("dark"),store.write("light")]);
 assert.equal(data.get(appearanceKey),"light");assert.equal(await store.read(),"light");
});
test("tabs reflect authorized experiences and never open future surfaces",()=>{
 assert.deepEqual(destinations(owner,"office").map(d=>d.id),["home","bookings","messages","team","more"]);
 assert.deepEqual(destinations(field,"technician").map(d=>d.id),["my-day","jobs","messages","timecards","more"]);
 assert.deepEqual(destinations(field,"office"),[]);assert.deepEqual(destinations(owner,"technician"),[]);
 assert.equal(canMessage(manager),true);assert.equal(canMessage({...field,technicianEligible:false}),false);
 assert.equal(destinationRoute("bookings","office"),null);assert.equal(destinationRoute("team","office"),null);
 assert.equal(resolveTabAccess([owner,field],"/office/field","home","office","office"),null);
 assert.equal(resolveTabAccess([owner],"/timecards/office","timecards","office","office"),null);
 assert.equal(resolveTabAccess([owner],"/office/revoked","home","office","office"),null);
 assert.equal(resolveTabAccess([dual],"/technician/dual","jobs","dual","office")?.experience,"technician");
 assert.equal(resolveTabAccess([owner,field],"/messages/field","messages","office","technician")?.workspace.id,"field");
});
test("route mapping preserves existing destinations and detail routes",()=>{
 assert.equal(activeDestination("/technician/field",undefined,"jobs"),"jobs");
 assert.equal(activeDestination("/jobs/field/job"),null);
 assert.equal(activeDestination("/","more"),"more");
 assert.deepEqual(destinationRoute("jobs","field"),{pathname:"/technician/[businessId]",params:{businessId:"field",view:"jobs"}});
 assert.deepEqual(destinationRoute("messages","office"),{pathname:"/messages/[businessId]",params:{businessId:"office"}});
});
test("workspace changes evict tenant queries and keys separate accounts and tenants",()=>{
 const removed:unknown[]=[];clearForWorkspaceChange({removeQueries:f=>removed.push(f)});
 assert.deepEqual(removed,[{queryKey:["tenant"]}]);
 assert.notDeepEqual(tenantQueryKey("a","office","jobs"),tenantQueryKey("a","field","jobs"));
 assert.notDeepEqual(tenantQueryKey("a","office","jobs"),tenantQueryKey("b","office","jobs"));
});
test("booking and customer message links preserve account and membership checks",()=>{
 const business="11111111-1111-4111-8111-111111111111",id="22222222-2222-4222-8222-222222222222";
 const target={type:"booking_confirmed",version:1,businessId:business,bookingId:id} as const;
 assert.ok(parseBookingNotification(target));assert.equal(bookingDestination(target,[owner]),null);
 assert.ok(bookingDestination(target,[{id:business,availableCapabilities:["operational_dashboard"]}]));
 assert.equal(bookingPendingAccountAllowed("a","b"),false);assert.equal(bookingPendingAccountAllowed(null,"a"),true);
 const message={businessId:business,conversationKey:"customer:"+id};
 assert.deepEqual(parseMessageTarget(message),message);
 assert.equal(parseMessageTarget({...message,type:"booking_confirmed"}),null);
 assert.equal(parseMessageTarget({...message,conversationKey:"other:"+id}),null);
});
