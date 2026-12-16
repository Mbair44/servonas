import assert from "node:assert/strict";
import test from "node:test";
import {verifyPlatformAdmin} from "../lib/platformAccess.ts";

const user={id:"user-1",email_confirmed_at:"2026-07-23T12:00:00Z"};
function session(allowed:boolean, options:{id?:string;error?:boolean;confirmed?:boolean}={}){
 let calls=0;
 return {get calls(){return calls},auth:{getUser:async()=>({data:{user:{id:options.id??user.id,email_confirmed_at:options.confirmed===false?null:user.email_confirmed_at}}})},
  rpc:async(name:"platform_admin_entitlement_verified")=>{assert.equal(name,"platform_admin_entitlement_verified");calls++;return {data:allowed,error:options.error?new Error("unavailable"):null}}};
}
test("platform access requires a matching current Auth identity and database entitlement",async()=>{
 assert.equal(await verifyPlatformAdmin(user,session(true)),true);
 assert.equal(await verifyPlatformAdmin({...user,email:"admin@servonas.com",user_metadata:{role:"platform_admin"}} as typeof user,session(false)),false);
 assert.equal(await verifyPlatformAdmin(user,session(true,{id:"other"})),false);
 assert.equal(await verifyPlatformAdmin(user,session(true,{confirmed:false})),false);
 assert.equal(await verifyPlatformAdmin(user,session(true,{error:true})),false);
 const s=session(true);
 assert.equal(await verifyPlatformAdmin(null,s),false);
 assert.equal(await verifyPlatformAdmin({...user,email_confirmed_at:""},s),false);
 assert.equal(s.calls,0);
});

test("legacy platform service-role endpoints require the shared session guard",async()=>{
 const {readFile}=await import("node:fs/promises");
 for(const route of ["inventory","inventory-images","blocked-dates","communications"]){
  const source=await readFile(new URL("../app/api/admin/"+route+"/route.ts",import.meta.url),"utf8");
  assert.match(source,/await hasPlatformAdminSession\(\)/);
  assert.doesNotMatch(source,/ADMIN_ACCESS_KEY|x-admin-key/);
 }
});
