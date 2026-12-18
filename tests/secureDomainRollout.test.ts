import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {isSecureFoundationPaused} from "../lib/secureFoundationRollout";
import {verifiedWebsiteBinding} from "../lib/websiteDomainEligibility";

test("domain operations fail closed for absent, paused and unavailable controls",async()=>{
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY,originalFetch=globalThis.fetch;
 try{
  process.env.NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:54321";
  process.env.SUPABASE_SERVICE_ROLE_KEY="local-test-key";
  const cases=[
   {body:{code:"PGRST205",message:"missing table"},status:404,paused:true},
   {body:[{paused:true}],status:200,paused:true},
   {body:[],status:200,paused:true},
   {body:{message:"database unavailable"},status:503,paused:true},
   {body:[{paused:false}],status:200,paused:false}
  ];
  for(const scenario of cases){
   globalThis.fetch=async(input,init)=>{
    assert.match(String(input),/secure_foundation_rollout_control/);
    assert.equal(init?.cache,"no-store");
    return new Response(JSON.stringify(scenario.body),{status:scenario.status,headers:{"content-type":"application/json"}});
   };
   assert.equal(await isSecureFoundationPaused(),scenario.paused);
  }
  globalThis.fetch=async()=>{throw new Error("network unavailable");};
  assert.equal(await isSecureFoundationPaused(),true);
 }finally{
  globalThis.fetch=originalFetch;
  if(url===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=url;
  if(key===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=key;
 }
});

function action(source:string,name:string){
 const start=source.indexOf(`export async function ${name}(`);
 assert.notEqual(start,-1,`Missing action ${name}`);
 const end=source.indexOf("\nexport async function ",start+1);
 return source.slice(start,end<0?undefined:end);
}

test("domain mutation actions authorize and check rollout before provider operations and writes",async()=>{
 const [customer,admin]=await Promise.all([
  readFile("app/app/[businessSlug]/settings/website/actions.ts","utf8"),
  readFile("app/app/admin/domains/actions.ts","utf8")
 ]);
 for(const [source,name,authorization] of [
  [customer,"syncManagedDomainRegistration","await managedDomainContext("],
  [admin,"syncRequestedDomainRegistration","await platformAdmin("],
  [customer,"purchaseManagedDomain","await managedDomainContext("],
  [customer,"purchaseManagedDomainLegacy","await managedDomainContextForLegacy("],
  [admin,"purchaseRequestedDomain","await platformAdmin("],
  [customer,"connectWebsiteDomain","canManageBusiness(role)"],
  [customer,"checkWebsiteDomain","canManageBusiness(role)"]
 ]){
  const body=action(source,name),auth=body.indexOf(authorization),guard=body.indexOf("await isSecureFoundationPaused()");
  assert.ok(auth>=0&&guard>auth,`${name} must authorize before checking rollout`);
  for(const effect of ["getVercelDomainOrder(","buyVercelDomain(","addVercelProjectDomain(","verifyVercelProjectDomain(",'.update({custom_domain:',".insert({business_id:"]){
   const index=body.indexOf(effect);
   assert.ok(index<0||guard<index,`${name}: ${effect} precedes guard`);
  }
 }
});

test("paused polling stops without refresh or another scheduled poll",async()=>{
 const poller=await readFile("components/ManagedDomainStatusPoller.tsx","utf8");
 assert.match(poller,/if\(result\.status==="paused"\)\{setStatus\("paused"\);return;\}if\(result\.status!==status\)/);
 assert.match(poller,/status==="paused"\?"Domain verification paused"/);
 assert.match(poller,/!\["registration_pending","registered"\]\.includes\(status\)\)return/);
});

test("existing published connected domains remain eligible independent of rollout",()=>{
 for(const domain of ["copperstatebounce.com","gilbertwaterheaterpro.com","lilypatchfloral.com","www.nrspartyrentals.com"]){
  const binding={domain,status:"published",domain_status:"connected"};
  assert.equal(verifiedWebsiteBinding([binding]),binding);
 }
});
