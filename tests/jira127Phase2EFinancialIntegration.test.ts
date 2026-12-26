import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as access from "../lib/access";

const localRequire=createRequire(import.meta.url);
function load(path:string, dependencies:Record<string,unknown>){
 const source=readFileSync(path,"utf8");
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports:Record<string,any>={};
 runInNewContext(code,{exports,require:(name:string)=>{
  if(Object.hasOwn(dependencies,name))return dependencies[name];
  if(name.startsWith("@/lib/"))return localRequire(resolve("lib",name.slice(6)+".ts"));
  throw new Error("Unexpected module "+name);
 },FormData,URL,Date,console,Promise,Number,String,Boolean,Math,JSON,RegExp,process,encodeURIComponent});
 return exports;
}
class Redirect extends Error{constructor(public path:string){super(path);}}
function fixture(role:string,initialGrant=false){
 let grant=initialGrant,authError=false;
 const rows:Record<string,Record<string,any>[]>={
  businesses:[{id:"tenant",slug:"tenant",owner_user_id:role==="owner"?"user":"other",is_deleted:false}],
  business_members:[{business_id:"tenant",user_id:"user",role}],
  customers:[{id:"customer",business_id:"tenant",is_deleted:false}],
  estimates:[],invoices:[],price_book_items:[],
 };
 const writes:{table:string;operation:string;value:any;filters:Record<string,any>}[]=[];
 const db={
  auth:{getUser:async()=>({data:{user:{id:"user"}}})},
  rpc:async(name:string,args:Record<string,string>)=>{
   assert.equal(args.p_business_id,"tenant");
   if(name==="financial_authorization")return authError?{data:null,error:{code:"XX000"}}:
    {data:{ordinary:["owner","admin"].includes(role)||(role==="manager"&&grant),
     permission_admin:["owner","admin"].includes(role)},error:null};
   if(name==="next_financial_document_number")return {data:args.p_document_type==="invoice"?"INV-1":"EST-1",error:null};
   throw new Error("Unexpected RPC "+name);
  },
  from:(table:string)=>{
   const filters:Record<string,any>={};
   let op="",value:any;
   const execute=async(single=false)=>{
    if(op){
     writes.push({table,operation:op,value,filters:{...filters}});
     const row={is_deleted:false,...value,id: value?.id??table+"-"+(rows[table]?.length??0)};
     if(op==="insert")(rows[table]??=[]).push(row);
     else if(op==="update"||op==="delete"){
      const matches=(rows[table]??[]).filter(item=>Object.entries(filters).every(([k,v])=>item[k]===v));
      if(op==="update")for(const item of matches)Object.assign(item,value);
      else rows[table]=(rows[table]??[]).filter(item=>!matches.includes(item));
     }
     return {data:single?row:null,error:null};
    }
    const matches=(rows[table]??[]).filter(row=>Object.entries(filters).every(([k,v])=>row[k]===v));
    return {data:single?matches[0]??null:matches,error:null};
   };
   const q:any={select:()=>q,eq:(k:string,v:any)=>{filters[k]=v;return q;},
    order:()=>q,limit:()=>q,insert:(v:any)=>{op="insert";value=v;return q;},
    update:(v:any)=>{op="update";value=v;return q;},delete:()=>{op="delete";return q;},
    maybeSingle:()=>execute(true),single:()=>execute(true),
    then:(resolve:any,reject:any)=>execute().then(resolve,reject)};
   return q;
  },
 };
 const navigation={redirect:(path:string)=>{throw new Redirect(path);},notFound:()=>{throw new Error("not found");}};
 const workspace=load("lib/workspace.ts",{
  "next/navigation":navigation,"react":{cache:(fn:unknown)=>fn},
  "./supabaseAdmin":{getSupabaseAdmin:()=>null},"./supabaseServer":{createSupabaseServerClient:async()=>db},
  "./platformAccess":{isServonasPlatformAdmin:async()=>false,platformAdminRole:"platform_admin"},
  "./entitlements/service":{getEntitlementSummary:async()=>({}),assertCanAccess:async()=>{}},
  "./entitlements/evaluate":{},"./entitlements/errors":{EntitlementAccessError:class extends Error{}},
 });
 const unavailable=new Proxy(()=>{throw Error("External service called");},{get:()=>()=>{throw Error("External service called");}});
 const dependencies:Record<string,unknown>={"next/navigation":navigation,"next/cache":{revalidatePath:()=>{}},
  "next/headers":{headers:async()=>new Headers()},"@/lib/workspace":workspace,"@/lib/access":access,
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>{throw Error("Privileged client forbidden");}},
  "@/lib/stripeConnect":unavailable,"@/lib/financial/stripeTax":unavailable,
  "@/lib/communications/estimateEmailService":unavailable,"@/lib/communications/invoiceEmailService":unavailable,
  "@/lib/communications/rentalLifecycleSms":unavailable,"@/lib/publicDocumentToken":unavailable,
 };
 const actions=(name:string)=>load("app/app/[businessSlug]/"+name+"/actions.ts",dependencies);
 return {actions,writes,rows,grant:(v:boolean)=>{grant=v;},fail:()=>{authError=true;}};
}
const line={name:"Slide",quantity:"2",unitType:"each",unitPrice:"62.50",internalCost:"12.00",
 discountType:"none",discountValue:"0",taxable:false};
function form(){
 const f=new FormData();
 for(const [key,value] of Object.entries({requestKey:"00000000-0000-4000-8000-000000000001",
 customerId:"customer",title:"Synthetic rental",linesJson:JSON.stringify([line]),feesJson:"[]",
 documentDiscountType:"none",depositType:"none",submissionMode:"draft"}))f.set(key,value);
 return f;
}
for(const role of ["owner","admin","manager"]){
 test("ordinary financial documents and price book persist for "+role,async()=>{
  const f=fixture(role,role==="manager");
  for(const [surface,action] of [["estimates","createEstimate"],["invoices","createInvoice"],["price-book","createPriceBookItem"]]){
   const input=form();
   if(surface==="price-book"){
    input.set("name","Slide");input.set("unitType","each");input.set("defaultUnitPrice","62.50");
    input.set("internalCost","12.00");input.set("isActive","on");
   }
   await assert.rejects(()=>f.actions(surface)[action]("tenant",{},input),e=>e instanceof Redirect&&e.path.includes(surface));
  }
  for(const table of ["estimates","invoices","price_book_items"]){
   const row=f.rows[table]?.[0];assert.equal(row?.business_id,"tenant",table);
  }
  assert.equal(f.rows.estimates[0].grand_total_cents,12500);
  assert.equal(f.rows.invoices[0].grand_total_cents,12500);
  assert.equal(f.rows.price_book_items[0].default_unit_price_cents,6250);
  assert.ok(f.writes.some(w=>w.table==="invoice_line_items"&&w.operation==="insert"));
  assert.ok(f.writes.some(w=>w.table==="estimate_line_items"&&w.operation==="insert"));
  const estimate=f.rows.estimates[0],invoice=f.rows.invoices[0],item=f.rows.price_book_items[0];
  const changed=form();changed.set("title","Updated synthetic rental");
  changed.set("linesJson",JSON.stringify([{...line,unitPrice:"70.00"}]));
  await assert.rejects(()=>f.actions("estimates").updateEstimate("tenant",estimate.id,{},changed),e=>e instanceof Redirect&&e.path.includes("estimates/"));
  await assert.rejects(()=>f.actions("invoices").updateInvoice("tenant",invoice.id,{},changed),e=>e instanceof Redirect&&e.path.includes("invoices/"));
  const price=form();price.set("name","Slide");price.set("unitType","each");price.set("defaultUnitPrice","70.00");price.set("internalCost","12.00");
  await assert.rejects(()=>f.actions("price-book").updatePriceBookItem("tenant",item.id,{},price),e=>e instanceof Redirect&&e.path.includes("price-book/"));
  assert.equal(estimate.grand_total_cents,14000);
  assert.equal(invoice.grand_total_cents,14000);
  assert.equal(item.default_unit_price_cents,7000);
 });
}
for(const role of ["manager","technician","staff"]){
 test("ungranted "+role+" cannot write ordinary financial documents",async()=>{
  const f=fixture(role);
  for(const [surface,action] of [["estimates","createEstimate"],["invoices","createInvoice"],["price-book","createPriceBookItem"]])
   await assert.rejects(()=>f.actions(surface)[action]("tenant",{},form()),e=>e instanceof Redirect&&e.path.includes("restricted"));
  assert.deepEqual(f.writes,[]);
 });
}
test("revocation and authorization errors deny subsequent writes",async()=>{
 const f=fixture("manager",true);
 const actions=f.actions("estimates");
 await assert.rejects(()=>actions.createEstimate("tenant",{},form()),e=>e instanceof Redirect&&e.path.includes("estimates/"));
 const before=f.writes.length;f.grant(false);
 await assert.rejects(()=>actions.createEstimate("tenant",{},form()),e=>e instanceof Redirect&&e.path.includes("restricted"));
 f.fail();
 await assert.rejects(()=>actions.createEstimate("tenant",{},form()),e=>e instanceof Redirect&&e.path.includes("restricted"));
 assert.equal(f.writes.length,before);
});
