import test from "node:test";
import assert from "node:assert/strict";
import {DashboardPreferenceSync,type DashboardSyncPorts} from "../apps/mobile/lib/dashboard-preference-sync";
import {defaultLayout,type Widget} from "../apps/mobile/lib/dashboard-layout";
import type {DashboardPreference} from "@servonas/shared";

const ids:Widget[]=["operations","attention","upcoming","workforce","financial"];
const defaults=defaultLayout(ids);
const changed=defaults.map(w=>w.id==="workforce"?{...w,visible:true}:w);
const clone=<T,>(value:T):T=>JSON.parse(JSON.stringify(value));
function fixture(){
 let cache:string|null=null,legacy:string|null=null,remote:DashboardPreference={schemaVersion:1,status:"ok",layout:clone(defaults),revision:null,updatedAt:null};
 let offline=false,cleared=false;
 const ports:DashboardSyncPorts={
  read:async()=>cache,write:async v=>{cache=v;},legacy:async()=>legacy,clear:async()=>{cache=null;legacy=null;cleared=true;},
  get:async()=>{if(offline)throw {status:0};return clone(remote);},
  put:async(layout,revision)=>{
   if(offline)throw {status:0};
   if(revision!==remote.revision)return {...clone(remote),status:"conflict"};
   remote={schemaVersion:1,status:"ok",layout:clone(layout),revision:(remote.revision??0)+1,updatedAt:"2026-12-20T00:00:00Z"};return clone(remote);
  }
 };
 return {ports,get cache(){return cache},get remote(){return remote},get cleared(){return cleared},
  set legacy(v:string|null){legacy=v},set offline(v:boolean){offline=v},set remote(v:DashboardPreference){remote=v}};
}
test("first use imports local preferences, then cloud wins on other devices",async()=>{
 const f=fixture();f.legacy=JSON.stringify(changed);
 const first=new DashboardPreferenceSync(f.ports,ids);await first.start();
 assert.equal(f.remote.revision,1);assert.deepEqual(first.getSnapshot().layout,changed);
 f.legacy=JSON.stringify(defaults);const second=new DashboardPreferenceSync(f.ports,ids);
 await second.start();assert.deepEqual(second.getSnapshot().layout,changed);
});
test("offline save persists pending draft and synchronizes against the same revision",async()=>{
 const f=fixture(),s=new DashboardPreferenceSync(f.ports,ids);await s.start();await s.save(defaults);
 f.offline=true;assert.equal(await s.save(changed),true);assert.equal(JSON.parse(f.cache!).pending,true);
 s.dispose();f.offline=false;const restored=new DashboardPreferenceSync(f.ports,ids);await restored.start();
 assert.deepEqual(f.remote.layout,changed);assert.equal(restored.getSnapshot().pending,false);
});
test("stale offline draft requires explicit resolution and detects another race",async()=>{
 const f=fixture(),s=new DashboardPreferenceSync(f.ports,ids);await s.start();await s.save(defaults);
 f.offline=true;await s.save(changed);f.offline=false;
 f.remote={...f.remote,revision:2,layout:clone(defaults)};
 await s.refresh();assert.equal(s.getSnapshot().conflict?.revision,2);assert.equal(f.remote.revision,2);
 f.remote={...f.remote,revision:3};
 await s.resolve("mine");assert.equal(s.getSnapshot().conflict?.revision,3);
 await s.resolve("mine");assert.equal(f.remote.revision,4);assert.deepEqual(f.remote.layout,changed);
});
test("choose cloud, restore defaults, and filter permissions",async()=>{
 const f=fixture(),s=new DashboardPreferenceSync(f.ports,ids);await s.start();await s.save(changed);
 f.offline=true;await s.save(defaults);f.offline=false;f.remote={...f.remote,revision:5};
 await s.refresh();await s.resolve("server");assert.deepEqual(s.getSnapshot().layout,changed);
 await s.save(defaultLayout(ids));assert.deepEqual(f.remote.layout,defaults);
 const limited=new DashboardPreferenceSync(f.ports,ids.filter(i=>i!=="financial"));await limited.start();
 assert.ok(limited.getSnapshot().layout.every(w=>w.id!=="financial"));
 await limited.save(changed);assert.ok(f.remote.layout.every(w=>w.id!=="financial"));
});
test("revocation clears local state and late responses after sign-out are ignored",async()=>{
 const f=fixture(),s=new DashboardPreferenceSync(f.ports,ids);await s.start();
 f.ports.get=async()=>{throw {status:403}};await s.refresh();assert.equal(f.cleared,true);assert.equal(s.getSnapshot().revoked,true);
 let finish!:(v:DashboardPreference)=>void;
 const delayed=new DashboardPreferenceSync({...f.ports,get:()=>new Promise(r=>{finish=r})},ids);
 const starting=delayed.start();await new Promise(r=>setTimeout(r,0));delayed.dispose();
 finish({schemaVersion:1,status:"ok",layout:changed,revision:10,updatedAt:null});await starting;
 assert.notEqual(delayed.getSnapshot().revision,10);
});
test("separate workspace controllers cannot apply one another's responses",async()=>{
 const a=fixture(),b=fixture(),sa=new DashboardPreferenceSync(a.ports,ids),sb=new DashboardPreferenceSync(b.ports,ids);
 await Promise.all([sa.start(),sb.start()]);await sa.save(changed);
 assert.deepEqual(sb.getSnapshot().layout,defaults);assert.equal(b.remote.revision,null);
});
test("permission downgrade removes financial eligibility before a subsequent save",async()=>{
 const f=fixture(),s=new DashboardPreferenceSync(f.ports,ids);await s.start();
 f.remote={...f.remote,layout:defaults.filter(w=>w.id!=="financial"),revision:1};
 await s.refresh();
 assert.ok(!s.getSnapshot().eligible.includes("financial"));
 assert.ok(!s.getSnapshot().layout.some(w=>w.id==="financial"));
});
test("a failed local write is never reported as an offline save",async()=>{
 const f=fixture(),s=new DashboardPreferenceSync({...f.ports,write:async()=>{throw Error("storage");}},ids);
 await s.start();assert.equal(await s.save(changed),false);
});
