import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as formParser from "../lib/rentalDeliveryRuleForm";

const id="27559910-5244-4c19-ba17-43e1ffb800a9";
function fixture(){
 const tags:string[]=[];
 const rows:any[]=[{id,business_id:"tenant",active:true,delivery_fee_override_cents:0,zone_overrides:{"20":2500}},
  {id:"other",business_id:"other",active:true,delivery_fee_override_cents:1234}];
 const db={from(){
  const filters:Array<(row:any)=>boolean>=[];
  let payload:any,operation="select";
  const q:any={
   select(){return q;},maybeSingle(){const found=rows.filter(row=>filters.every(f=>f(row)));
    if(operation==="update"&&found.length===1)Object.assign(found[0],payload);
    if(operation==="delete"&&found.length===1)rows.splice(rows.indexOf(found[0]),1);
    return {data:found[0]??null,error:null};},eq(key:string,value:unknown){filters.push(row=>row[key]===value);return q;},
   neq(key:string,value:unknown){filters.push(row=>row[key]!==value);return q;},
   limit(){return q;},delete(){operation="delete";return q;},update(value:unknown){operation="update";payload=value;return q;},
   insert(value:unknown){operation="insert";payload=value;return q;},
   single(){
    if(operation==="insert"){const row={...payload,id:"new"};rows.push(row);return {data:row,error:null};}
    const found=rows.filter(row=>filters.every(f=>f(row)));
    if(operation==="update"&&found.length===1)Object.assign(found[0],payload);
    return {data:found[0]??null,error:found.length===1?null:{code:"missing"}};
   },
   then(resolve:(value:unknown)=>unknown){return Promise.resolve(resolve({data:rows.filter(row=>filters.every(f=>f(row))),error:null}));}
  };return q;
 }};
 const exports:any={};
 const modules:Record<string,unknown>={
  "@/lib/rentalDeliveryRuleForm":formParser,"next/cache":{revalidatePath:()=>undefined,revalidateTag:(tag:string)=>tags.push(tag)},
  "next/navigation":{redirect:(path:string)=>{throw Error(path);}},
  "@/lib/workspace":{requireWorkspaceCapability:async()=>({supabase:db,business:{id:"tenant"},role:"owner"})},
  "@/lib/access":{canManageBusiness:()=>true},
  "@/lib/bookingTime":{},"@/lib/deliveryPricing":{},"@/lib/stripeTaxCodes":{}
 };
 const source=readFileSync(new URL("../app/app/[businessSlug]/booking/actions.ts",import.meta.url),"utf8");
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
  {exports,require:(name:string)=>{if(!(name in modules))throw Error(name);return modules[name];}});
 return {rows,tags,manage:exports.manageRentalDeliveryRule as (slug:string,form:FormData)=>Promise<void>,save:exports.saveRentalDeliveryRule as (slug:string,form:FormData)=>Promise<void>};
}
function form(mode:string,amount=""){
 const f=new FormData();f.set("ruleId",id);f.set("active","on");f.set("minimumRentalSubtotal","40");
 f.set("deliveryFeeMode",mode);f.set("deliveryFeeOverride",amount);f.set("category","Tables & Chairs");
 f.set("zoneOverride_20","inherit");return f;
}
test("save action edits, clears and reloads explicit zero and null within tenant",async()=>{
 const {rows,save}=fixture();
 for(const [mode,amount,expected] of [["custom","12.50",1250],["free","",0],["inherit","",null]] as const){
  await assert.rejects(save("tenant",form(mode,amount)),/success=/);
  assert.equal(rows[0].delivery_fee_override_cents,expected);
  assert.equal(rows[0].minimum_rental_subtotal_cents,4000);
  assert.equal(rows[0].zone_overrides["20"],null);
  assert.equal(formParser.rentalDeliveryOverrideMode(rows[0].delivery_fee_override_cents),mode);
  assert.equal(rows[1].delivery_fee_override_cents,1234);
 }
 await assert.rejects(save("tenant",form("custom")),/error=/);
 assert.equal(rows[0].delivery_fee_override_cents,null);
});
test("save action inserts blank inherited value and rejects foreign rule edits",async()=>{
 const {rows,save}=fixture();
 const foreign=form("free");foreign.set("ruleId","00000000-0000-4000-8000-000000000099");
 await assert.rejects(save("tenant",foreign),/error=/);
 const fresh=form("inherit");fresh.delete("ruleId");fresh.delete("active");
 await assert.rejects(save("tenant",fresh),/success=/);
 assert.equal(rows.at(-1).business_id,"tenant");assert.equal(rows.at(-1).delivery_fee_override_cents,null);
});

test("rule management deactivates and deletes only within tenant and invalidates public cache",async()=>{
 const {rows,tags,manage,save}=fixture();
 const f=new FormData();f.set("ruleId",id);f.set("operation","deactivate");
 await assert.rejects(manage("tenant",f),/success=/);assert.equal(rows[0].active,false);
 f.set("operation","delete");
 await assert.rejects(manage("tenant",f),/error=/);
 f.set("confirmDelete","on");await assert.rejects(manage("tenant",f),/success=/);
 assert.equal(rows.length,1);assert.equal(rows[0].business_id,"other");
 await assert.rejects(save("tenant",form("inherit")),/error=/);
 assert.deepEqual(tags,["public-promotion-inventory","public-promotion-inventory"]);
});
