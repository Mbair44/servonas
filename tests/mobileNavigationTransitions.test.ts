import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const mobileRequire=createRequire(new URL("../apps/mobile/package.json",import.meta.url));
const {QueryClient}=mobileRequire("@tanstack/react-query");
import type {Workspace} from "@servonas/shared";
import {NavigationState} from "../apps/mobile/lib/navigation-state";
import {tenantQueryKey} from "../apps/mobile/lib/queryState";
import {routeWorkspace, destinations} from "../apps/mobile/lib/destinations";
import {bookingDestination,bookingPendingAccountAllowed} from "../packages/shared/src/bookingNotification";

const office:Workspace={id:"A",displayName:"Office A",membershipRole:"owner",technicianEligible:false,availableCapabilities:["operational_dashboard","financial_dashboard","assigned_jobs_read"]};
const field:Workspace={id:"B",displayName:"Field B",membershipRole:"staff",technicianEligible:true,availableCapabilities:["assigned_jobs_read"]};
const dual:Workspace={id:"D",displayName:"Manager and assigned technician",membershipRole:"manager",technicianEligible:true,availableCapabilities:["operational_dashboard","assigned_jobs_read"]};
const restricted:Workspace={id:"C",displayName:"Staff C",membershipRole:"staff",technicianEligible:false,availableCapabilities:[]};
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve};}
function fixture(){
 let saved:{workspace:string|null;experience:string|null}={workspace:"A",experience:"office"};
 let available=[office,field,restricted,dual],user="u1";
 let pending:ReturnType<typeof deferred<{user:{id:string};workspaces:Workspace[]}>>|null=null;
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 const nav=new NavigationState({
  authorize:async()=>{if(pending){const p=pending;pending=null;return p.promise;}return {user:{id:user},workspaces:available};},
  read:async()=>saved,
  write:async s=>{saved={workspace:s.workspaceId,experience:s.experience};},
  reset:()=>{void client.cancelQueries({queryKey:["tenant"]});client.removeQueries({queryKey:["tenant"]});}
 });
 return {nav,client,get saved(){return saved;},set available(v:Workspace[]){available=v;},set user(v:string){user=v;},set pending(v:typeof pending){pending=v;}};
}
test("workspace A to B and back updates the authoritative header and tabs",async()=>{
 const f=fixture();await f.nav.session("u1");
 assert.equal(await f.nav.select("B"),true);
 assert.equal(f.nav.getSnapshot().workspaces.find(w=>w.id===f.nav.getSnapshot().workspaceId)?.displayName,"Field B");
 assert.equal(f.nav.getSnapshot().experience,"technician");assert.equal(f.saved.workspace,"B");
 assert.equal(await f.nav.select("A","office"),true);assert.equal(f.nav.getSnapshot().workspaceId,"A");assert.equal(f.saved.experience,"office");
});
test("office and technician transitions from More update the same state and persist",async()=>{
 const f=fixture();await f.nav.session("u1");
 await f.nav.select("D","technician");
 assert.equal(f.nav.getSnapshot().experience,"technician");
 assert.deepEqual(destinations(dual,f.nav.getSnapshot().experience!).map(d=>d.id),["my-day","jobs","messages","timecards","more"]);
 await f.nav.select("D","office");assert.equal(f.saved.experience,"office");
 assert.equal(destinations(dual,f.nav.getSnapshot().experience!)[0].id,"home");
});
test("switch while a tenant request is pending rejects late cache writes",async()=>{
 const f=fixture();await f.nav.session("u1");
 const late=deferred<string>(),key=tenantQueryKey("u1","A","job");
 const result=f.client.fetchQuery({queryKey:key,queryFn:()=>late.promise}).catch(()=>null);
 await f.nav.select("B");late.resolve("private A");await result;await new Promise(r=>setTimeout(r,0));
 assert.equal(f.client.getQueryData(key),undefined);assert.equal(f.client.getQueryData(tenantQueryKey("u1","B","job")),undefined);
 await f.nav.select("A");assert.equal(f.client.getQueryData(key),undefined);
});
test("different permissions and revoked membership reject unauthorized selections",async()=>{
 const f=fixture();await f.nav.session("u1");
 assert.equal(await f.nav.select("B","office"),false);
 assert.equal(await f.nav.select("C","office"),false);
 f.available=[field];assert.equal(await f.nav.select("A","office"),false);
 assert.equal(f.nav.getSnapshot().workspaceId,"B");assert.equal(f.nav.getSnapshot().experience,"technician");
});
test("superseded membership responses cannot restore an old selection",async()=>{
 const f=fixture();await f.nav.session("u1");
 const delayed=deferred<{user:{id:string};workspaces:Workspace[]}>();f.pending=delayed;
 const first=f.nav.select("A","technician");await f.nav.select("B");
 delayed.resolve({user:{id:"u1"},workspaces:[office,field]});
 assert.equal(await first,false);assert.equal(f.nav.getSnapshot().workspaceId,"B");assert.equal(f.saved.workspace,"B");
});
test("notification targets revalidate membership after switching",async()=>{
 const f=fixture();await f.nav.session("u1");await f.nav.select("B");
 const route=routeWorkspace("/jobs/A/job");assert.equal(route?.id,"A");
 assert.equal(await f.nav.select(route!.id,"office"),true);
 const target={type:"booking_confirmed",version:1,businessId:"A",bookingId:"11111111-1111-4111-8111-111111111111"} as const;
 assert.equal(bookingDestination(target,[office])?.businessId,"A");
 assert.equal(bookingDestination(target,[field]),null);
 assert.equal(bookingPendingAccountAllowed("u1","u2"),false);
 f.available=[field];assert.equal(await f.nav.select("A","office"),false);
 assert.deepEqual(routeWorkspace("/rental-notice/A/booking"),{id:"A",experience:"office"});
});
test("restart restores only authorized persisted selections",async()=>{
 const f=fixture();await f.nav.session("u1");await f.nav.select("B");
 await f.nav.session("u1");assert.equal(f.nav.getSnapshot().workspaceId,"B");assert.equal(f.nav.getSnapshot().experience,"technician");
 f.available=[office];await f.nav.session("u1");assert.equal(f.nav.getSnapshot().workspaceId,null);
 assert.equal(await f.nav.select("A","office"),true);
});
test("sign-out and subsequent sign-in reject prior account responses",async()=>{
 const f=fixture();await f.nav.session("u1");
 const delayed=deferred<{user:{id:string};workspaces:Workspace[]}>();f.pending=delayed;
 const old=f.nav.select("B");await f.nav.session(null);
 assert.equal(f.nav.getSnapshot().phase,"signed-out");assert.equal(f.nav.getSnapshot().workspaceId,null);
 f.user="u2";f.available=[field];await f.nav.session("u2");
 delayed.resolve({user:{id:"u1"},workspaces:[office]});assert.equal(await old,false);
 assert.equal(f.nav.getSnapshot().userId,"u2");assert.equal(f.nav.getSnapshot().workspaceId,null);
 assert.equal(await f.nav.select("B","technician"),true);
});
test("notification routes retain the intended workspace and required experience",()=>{
 assert.deepEqual(routeWorkspace("/messages/B"),{id:"B",experience:null});
 assert.deepEqual(routeWorkspace("/booking-settings/A"),{id:"A",experience:"office"});
 assert.deepEqual(routeWorkspace("/timecards/B"),{id:"B",experience:"technician"});
});
