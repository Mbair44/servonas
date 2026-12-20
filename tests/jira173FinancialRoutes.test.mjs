import test,{mock} from "node:test";
import assert from "node:assert/strict";

test("financial API denies nonfinancial roles and cross-tenant access before RPC; operational counts are uncapped",{
 skip:typeof mock.module!=="function"
},async()=>{
 let role="owner",rpcCalls=0,queries=[],rpcReply={error:{code:"42501"},data:null};
 const tenant="10000000-0000-4000-8000-000000000001";
 class MobileApiError extends Error{constructor(code,message,status){super(message);this.code=code;this.status=status;}}
 const db={
  rpc:async()=>{rpcCalls++;return rpcReply;},
  from(table){
   const q={table,filters:[],head:false,
    select(_columns,opts){this.head=!!opts?.head;return this;},
    eq(k,v){this.filters.push([k,v]);return this;},gte(){return this;},lt(){return this;},
    not(k,v,x){this.filters.push([k,x]);return this;},in(k,v){this.filters.push([k,v]);return this;},
    is(k,v){this.filters.push([k,v]);return this;},order(){return this;},limit(){return this;},
    then(resolve){queries.push([table,this.head,this.filters]);return Promise.resolve({error:null,count:this.head?125:null,data:[]}).then(resolve);}
   };return q;
  }
 };
 const mockFile=(path,exports)=>mock.module(new URL(path,import.meta.url),{exports});
 mockFile("../lib/mobileApi.ts",{MobileApiError,newMobileRequestId:()=>"request",
  createMobileAuthorizationContext:async()=>({supabase:db}),
  requireMobileWorkspace:(_context,id)=>{if(id!==tenant)throw new MobileApiError("FORBIDDEN","Denied",403);return {id:tenant,displayName:"Workspace",technicianEligible:false,membershipRole:role,availableCapabilities:role==="owner"||role==="admin"?["financial_dashboard"]:[]};}
 });
 mockFile("../lib/mobileApiResponse.ts",{mobileSuccess:data=>Response.json(data),mobileError:()=>Response.json({}, {status:405}),
  handleMobileApiError:e=>Response.json({error:e.message},{status:e.status??500})});
 mockFile("../lib/mobileReadModels.ts",{mobileBusiness:async()=>({timezone:"America/Phoenix"}),
  localDayBounds:()=>({date:"2026-12-20",start:"start",end:"end"}),active:["pending","scheduled"],
  summary:row=>row,requireOffice:()=>{}});
 const financial=await import("../app/api/v1/mobile/businesses/[businessId]/dashboard-financials/route.ts");
 const home=await import("../app/api/v1/mobile/businesses/[businessId]/owner-home/route.ts");
 const req=new Request("https://example.test"),params=id=>({params:Promise.resolve({businessId:id})});
 for(role of ["manager","staff"]){assert.equal((await financial.GET(req,params(tenant))).status,403);}
 assert.equal((await financial.GET(req,params("b"))).status,403);assert.equal(rpcCalls,0);
 for(role of ["owner","admin"]){assert.equal((await financial.GET(req,params(tenant))).status,403);}
 assert.equal(rpcCalls,2); // Database revocation overrides the workspace projection.
 rpcReply={error:{code:"XX000"},data:null};
 assert.equal((await financial.GET(req,params(tenant))).status,503);
 rpcReply={error:null,data:{schemaVersion:1,available:false,timezone:"America/Phoenix",asOfDate:"2026-12-20",
  currency:null,collectedTodayCents:null,collectedMonthCents:null,outstandingCents:null,bookedMonthCents:null,
  confirmedMonthCount:null,upcoming30DayCents:null}};
 const unavailable=await financial.GET(req,params(tenant));assert.equal(unavailable.status,200);
 assert.equal((await unavailable.json()).available,false);
 role="owner";const result=await home.GET(req,params(tenant));assert.equal(result.status,200);
 assert.equal((await result.json()).operational.jobsToday,125);
 assert.ok(queries.filter(([,head])=>head).every(([, ,filters])=>filters.some(([k,v])=>k==="business_id"&&v===tenant)));
});
