import {test} from "node:test";
import assert from "node:assert/strict";
import type {SupabaseClient} from "@supabase/supabase-js";
import {getEffectiveEntitlement} from "../lib/entitlements/service";

function fixture(plan:string|null,source:string,key:string,extra:Record<string,unknown>={}){
 const row={id:"ent",business_id:"biz",entitlement_key:key,status:"active",source,
  starts_at:"2020-01-01T00:00:00Z",ends_at:"2020-02-01T00:00:00Z",metadata:{},created_at:"2020-01-01",updated_at:"2020-01-01"};
 const db={rpc:async()=>({data:{plan,suspended:false,complimentary:false,overrides:{},...extra}}),
  from:()=>({select(){return this},eq(){return this},count:0,order(){return ++this.count===2?Promise.resolve({data:[row]}):this}})} as unknown as SupabaseClient;
 return getEffectiveEntitlement(db,"biz");
}
test("expired pilot and paid grants resolve to Starter without rewriting history",async()=>{
 for(const [source,key] of [["pilot","pilot"],["billing_sync","growth"]]){
  const result=await fixture("starter",source,key);
  assert.equal(result.entitlement?.entitlement_key,"starter");
  assert.equal(result.entitlement?.source,"system");
  assert.equal(result.lifecycleFallback,true);
 }
});
test("suspension and explicit complimentary access retain precedence",async()=>{
 const suspended=await fixture(null,"pilot","pilot",{suspended:true});
 assert.equal(suspended.entitlement?.status,"suspended");
 const grant=await fixture("scale","pilot","pilot",{complimentary:true});
 assert.equal(grant.entitlement?.entitlement_key,"scale");
 assert.equal(grant.lifecycleFallback,false);
});
test("active grandfathered pilot remains unchanged",async()=>{
 const result=await fixture("pilot","pilot","pilot");
 assert.equal(result.entitlement?.entitlement_key,"pilot");
 assert.equal(result.lifecycleFallback,false);
});
