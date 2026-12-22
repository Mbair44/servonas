import test from "node:test";
import assert from "node:assert/strict";
import {applyCapabilityOverrides,getCapabilityAccess,getEntitlementSummary} from "../lib/entitlements/service.ts";

function db(snapshot:unknown,rows:unknown[],error:unknown=null){
 const chain={select(){return this;},eq(){return this;},order(){return this;},then(resolve:(x:unknown)=>unknown){return Promise.resolve({data:rows,error:null}).then(resolve);}};
 return {rpc:async()=>({data:snapshot,error}),from:()=>chain} as never;
}
const starter={id:"ent",business_id:"b",entitlement_key:"starter",status:"active",source:"system",starts_at:"2020-01-01",ends_at:null,metadata:{},created_at:"2020-01-01",updated_at:"2020-01-01"};
const snapshot={plan:"starter",suspended:false,complimentary:false,grant_ends_at:null,overrides:{}};
test("complimentary plan replaces display and expires at the supplied time",async()=>{
 const summary=await getEntitlementSummary(db({...snapshot,plan:"scale",complimentary:true,grant_ends_at:"2099-01-01"},[starter]),"b");
 assert.equal(summary.name,"Scale");assert.equal(summary.complimentary,true);assert.equal(summary.complimentaryEndsAt,"2099-01-01");
});
test("suspension denies even a complimentary grant",async()=>{
 const access=await getCapabilityAccess(db({...snapshot,plan:null,suspended:true,complimentary:false},[starter]),"b","inventory");
 assert.equal(access.allowed,false);assert.equal(access.reason,"suspended");
});
test("approved overrides are bounded and security-sensitive features cannot be granted",()=>{
 const caps=applyCapabilityOverrides(["inventory"],{timekeeping:true,sms_messaging:true,inventory:false});
 assert.deepEqual(caps,["timekeeping","inventory"]);
});
test("verification errors fail closed",async()=>{
 await assert.rejects(()=>getCapabilityAccess(db(null,[starter],{code:"unavailable"}),"b","inventory"));
});
test("explicit denial and approved grant affect server access",async()=>{
 const client=db({...snapshot,overrides:{timekeeping:true,advanced_reporting:false}},[starter]);
 assert.equal((await getCapabilityAccess(client,"b","timekeeping")).allowed,true);
 const scale=db({...snapshot,plan:"scale",complimentary:true,overrides:{advanced_reporting:false}},[starter]);
 assert.equal((await getCapabilityAccess(scale,"b","advanced_reporting")).allowed,false);
});
