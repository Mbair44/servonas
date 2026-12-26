import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {MobileApiError,requireMobileWorkspace,type MobileAuthorizationContext} from "../lib/mobileApi";

const tenant="00000000-0000-4000-8000-000000000001";
const other="00000000-0000-4000-8000-000000000002";
const requestId="00000000-0000-4000-8000-000000000003";
type Action="clock-in"|"clock-out"|"start-break"|"end-break";

// Run the actual route module with an isolated authenticated context and no network clients.
function route(action:Action,options:{member?:boolean;active?:boolean;enabled?:boolean;rpcError?:string}={}){
 const calls:{name:string;args:unknown}[]=[];
 const db={
  from(table:string){
   assert.equal(table,"employees");
   const filters:unknown[]=[];
   return {select(){return this;},eq(key:string,value:unknown){filters.push([key,value]);return this;},
    async maybeSingle(){calls.push({name:"employee",args:filters});return {data:{id:"employee",is_active:options.active!==false}};}};
  },
  async rpc(name:string,args:unknown){calls.push({name,args});return {data:"synthetic-record",error:options.rpcError?{code:options.rpcError}:null};}
 };
 const context={user:{id:"synthetic-user"},supabase:db,workspaces:options.member===false?[]:[{id:tenant},{id:other}]} as unknown as MobileAuthorizationContext;
 const response={
  mobileSuccess:(data:unknown)=>Response.json(data),
  handleMobileApiError:(e:MobileApiError)=>Response.json({code:e.code},{status:e.status}),
  mobileError:()=>Response.json({}, {status:405}),
 };
 const modules:Record<string,unknown>={
  "@/lib/mobileApi":{MobileApiError,requireMobileWorkspace,createMobileAuthorizationContext:async()=>context,newMobileRequestId:()=>requestId},
  "@/lib/mobileApiResponse":response,
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>({from:()=>({select(){return this;},eq(){return this;},
   async maybeSingle(){calls.push({name:"settings",args:null});return {data:{enabled:options.enabled!==false}};}})})},
 };
 const source=readFileSync(`app/api/v1/mobile/businesses/[businessId]/timekeeping/${action}/route.ts`,"utf8");
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports:Record<string,unknown>={};
 runInNewContext(code,{exports,require:(name:string)=>{if(!(name in modules))throw new Error(name);return modules[name];},
  Response,Date,Promise,console});
 const post=exports.POST as (request:Request,params:{params:Promise<{businessId:string}>})=>Promise<Response>;
 return {calls,post};
}
async function request(action:Action,options:Parameters<typeof route>[1],businessId=tenant,body:unknown={requestId,paid:true}){
 const f=route(action,options);
 const response=await f.post(new Request("http://localhost/timekeeping",{method:"POST",body:JSON.stringify(body)}),{params:Promise.resolve({businessId})});
 return {...f,response,data:await response.json()};
}
for(const action of ["clock-in","clock-out","start-break","end-break"] as const){
 test(`native ${action} scopes employee and RPC to the selected workspace`,async()=>{
  const f=await request(action,{},other);
  assert.equal(f.response.status,200);
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls[0].args)),[["business_id",other],["auth_user_id","synthetic-user"]]);
  const rpc=f.calls.find(c=>c.name.startsWith("timekeeping_"))!;
  assert.equal(rpc.name,action==="clock-in"?"timekeeping_clock_in":action==="clock-out"?"timekeeping_clock_out":"timekeeping_break");
  const args=rpc.args as Record<string,unknown>;
  assert.equal(args.p_business_id,other);assert.equal(args.p_client_request_id,requestId);
  assert.equal("employee_id" in args,false);
  if(action.includes("break"))assert.equal(args.p_start,action==="start-break");
 });
 test(`native ${action} rejects revoked membership, inactive identity and invalid requests before mutation`,async()=>{
  for(const [options,body,status] of [[{member:false},{requestId},403],[{active:false},{requestId},403],[{},{requestId:"bad"},400]] as const){
   const f=await request(action,options,tenant,body);
   assert.equal(f.response.status,status);
   assert.equal(f.calls.some(c=>c.name.startsWith("timekeeping_")),false);
  }
 });
 test(`native ${action} preserves backend conflict handling`,async()=>{
  const f=await request(action,{rpcError:"P0002"});
  assert.equal(f.response.status,409);
 });
}
test("disabled timekeeping prevents clock-in but permits closing an existing shift",async()=>{
 const start=await request("clock-in",{enabled:false});
 assert.equal(start.response.status,412);
 assert.equal(start.calls.some(c=>c.name==="timekeeping_clock_in"),false);
 const end=await request("clock-out",{enabled:false});
 assert.equal(end.response.status,200);
 assert.equal(end.calls.some(c=>c.name==="timekeeping_clock_out"),true);
});
