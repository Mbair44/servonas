import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";

const endpoint=readFileSync("app/api/public-booking/[businessSlug]/setup-service/route.ts","utf8");
const client=readFileSync("components/PartyRentalBookingClient.tsx","utf8");

test("public setup disclosure reads the tenant's configured minimum and description",async()=>{
 const queried:string[]=[];
 const db={from:(table:string)=>({select:(columns:string)=>{queried.push(`${table}:${columns}`);return {eq:()=>({maybeSingle:async()=>({data:{enabled:true,allow_package_setup:true,service_name:"Furniture service",service_description:"Staff place and later collect selected furniture.",minimum_charge_cents:2375}})})};}})};
 const exports:Record<string,any>={};
 const modules:Record<string,unknown>={
  "next/server":{NextResponse:{json:(value:unknown,options?:{headers?:HeadersInit})=>Response.json(value,{headers:options?.headers})}},
  "@/app/book/[businessSlug]/loadPublicBookingData":{loadPublicBookingSettings:async()=>({business_id:"tenant-42"})},
  "@/lib/mixedCheckoutGate":{mixedPackageCheckoutEnabled:()=>false,standalonePackageCheckoutEnabled:()=>false},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>db},
  "@/lib/setupCheckoutGate":{setupServiceCheckoutEnabledForBusiness:()=>true,setupServicePerProductSelectionEnabledForBusiness:()=>true},
 };
 runInNewContext(ts.transpileModule(endpoint,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:(name:string)=>modules[name]});
 const response=await exports.GET(new Request("https://example.test/api/public-booking/tenant-42/setup-service"),{params:Promise.resolve({businessSlug:"tenant-42"})});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{enabled:true,name:"Furniture service",description:"Staff place and later collect selected furniture.",minimumChargeCents:2375,allowPackageSetup:true,perProductSelectionEnabled:true,mixedCheckoutEnabled:false,standalonePackageCheckoutEnabled:false});
 assert.ok(queried.includes("rental_setup_service_settings:enabled,service_name,service_description,minimum_charge_cents,allow_package_setup"));
 assert.equal(response.headers.get("cache-control"),"no-store");
});

test("both checkout layouts disclose the configured minimum and description before customer fields",()=>{
 assert.match(client,/minimumChargeCents:Number\(v\.minimumChargeCents\?\?0\)/);
 assert.equal((client.match(/setupService\.description&&<small>\{setupService\.description\}<\/small>/g)??[]).length,3);
 assert.equal((client.match(/Minimum setup charge: \{money\(setupService\.minimumChargeCents\)\} once per booking across all selected equipment, including tables and chairs\./g)??[]).length,3);
 assert.ok(client.indexOf("Minimum setup charge:")<client.indexOf('<div className="form-grid"><label><span className="booking-field-title">Preferred delivery window'));
 assert.match(client,/packageSetupRestricted/);
 assert.match(client,/setSelectedSetupProductIds\(current=>event\.target\.checked/);
});
