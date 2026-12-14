import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { canManageFinancials } from "../lib/access";
import { isServonasPlatformAdmin, platformAdminRole } from "../lib/platformAccess";
import { loadReconciliationBookings } from "../lib/financial/reconciliationBookings";
import { reconcileBooking, reconciliationSummary } from "../lib/financial/revenueReconciliation";

const root = path.resolve(process.cwd());
const business = { id: "business-a", slug: "acme", owner_user_id: "owner", name: "Acme", timezone: "America/Phoenix", industry_profile: null, is_deleted: false };
const memberships: Record<string,string> = { owner:"owner", admin:"admin", manager:"manager", employee:"staff", collector:"staff" };
const actors: Record<string,any> = {
 owner:{id:"owner",email:"owner@example.test",email_confirmed_at:"2026-01-01"},
 admin:{id:"admin",email:"admin@example.test",email_confirmed_at:"2026-01-01"},
 manager:{id:"manager",email:"manager@example.test",email_confirmed_at:"2026-01-01"},
 employee:{id:"employee",email:"employee@example.test",email_confirmed_at:"2026-01-01"},
 collector:{id:"collector",email:"collector@example.test",email_confirmed_at:"2026-01-01"},
 platform:{id:"platform",email:"verified@servonas.com",email_confirmed_at:"2026-01-01"},
 unverified:{id:"unverified",email:"unverified@servonas.com",email_confirmed_at:null},
};
class RedirectSignal extends Error { constructor(readonly destination:string){super(`redirect:${destination}`);} }
const jsxRuntime={jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props}),Fragment:"fragment"};

function database(role:string, log:any[], options:{platform?:boolean; rows?:Record<string,any[]>; jobDetail?:any; workspaceBusiness?:any; membership?:boolean}={}) {
 const user=actors[role]??actors.manager;
 const db:any={auth:{getUser:async()=>({data:{user}})},storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:null}})})},rpc:async(name:string,args:any)=>{log.push({kind:"rpc",name,args});return {data:null,error:null}}};
 db.from=(table:string)=>{
  const q:any={table,selection:"",filters:[],operation:"select"};
  const chain=(method:string)=>(...args:any[])=>{if(method==="select")q.selection=String(args[0]);else q.filters.push([method,...args]);return q;};
  for(const m of ["select","eq","neq","not","is","in","gte","gt","lt","lte","ilike","order","limit","range","match","or"])q[m]=chain(m);
  q.update=(value:any)=>{q.operation="update";q.payload=value;log.push({kind:"mutation",table,operation:"update",value});return q};
  q.insert=(value:any)=>{q.operation="insert";q.payload=value;log.push({kind:"mutation",table,operation:"insert",value});return q};
  q.delete=()=>{q.operation="delete";log.push({kind:"mutation",table,operation:"delete"});return q};
  const finish=()=>{
   log.push({kind:q.operation,table,selection:q.selection,filters:q.filters});
   let rows=options.rows?.[table]??[];
   if(table==="businesses")rows=[options.workspaceBusiness??business];
   if(table==="business_members")rows=options.membership===false?[]:[{role:memberships[role]??"staff"}];
   if(table==="jobs"&&options.jobDetail)rows=[options.jobDetail];
   if(q.operation==="select"&&q.selection&&rows.length&&q.selection!=="*"){
    const columns=q.selection.split(",").map((s:string)=>s.trim().split("!")[0].split("(")[0]).filter((s:string)=>/^[a-z_][a-z_0-9]*$/i.test(s));
    rows=rows.map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>columns.includes(key))));
   }
   const data=q.operation==="select"?rows:[];
   return {data,error:null,count:data.length};
  };
  q.maybeSingle=async()=>{const r=finish();return {...r,data:r.data[0]??null}};
  q.single=async()=>{const r=finish();return {...r,data:r.data[0]??null}};
  q.then=(resolve:any,reject:any)=>Promise.resolve(finish()).then(resolve,reject);
  return q;
 };
 return db;
}

function workspaceFor(role:string, calls:any[], extra:{platform?:boolean;adminDb?:any;rows?:Record<string,any[]>;workspaceBusiness?:any;membership?:boolean}={}) {
 const session=database(role,calls,extra), admin=extra.adminDb??session;
 const modules:Record<string,any>={
  "next/navigation":{redirect:(url:string):never=>{throw new RedirectSignal(url)},notFound:():never=>{throw new Error("notFound")}},
  "react":{cache:(fn:any)=>fn},
  "./supabaseAdmin":{getSupabaseAdmin:()=>admin},
  "./supabaseServer":{createSupabaseServerClient:async()=>session},
  "./platformAccess":{isServonasPlatformAdmin,platformAdminRole},
  "./access":{canManageFinancials},
  "./entitlements/service":{assertCanAccess:async()=>{},getEntitlementSummary:async()=>({entitlement:null,effectiveStatus:"active",name:"Test",capabilities:[],limits:{}})},
  "./entitlements/catalog":{entitlementCatalog:[],isEntitlementCode:()=>false},
  "./entitlements/errors":{EntitlementAccessError:class extends Error{},EntitlementEvaluationError:class extends Error{}},
 };
 const filename=path.join(root,"lib/workspace.ts"),source=readFileSync(filename,"utf8");
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const mod={exports:{} as any};
 vm.runInNewContext(js,{module:mod,exports:mod.exports,require:(id:string)=>{if(modules[id])return modules[id];throw new Error(`Unexpected workspace dependency ${id}`)},process,console,URL,encodeURIComponent,Promise,Set,Map,Error},{filename});
 return {workspace:mod.exports,session,admin};
}

function loadApplicationModule(relative:string,overrides:Record<string,any>) {
 const filename=path.join(root,relative),source=readFileSync(filename,"utf8");
 const jsx:Record<string,any>={"react/jsx-runtime":jsxRuntime};
 const mod={exports:{} as any};
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 vm.runInNewContext(js,{module:mod,exports:mod.exports,require:(id:string)=>{
  if(Object.hasOwn(overrides,id))return overrides[id];
  if(jsx[id])return jsx[id];
  if(id==="next/link")return {__esModule:true,default:"a"};
  if(id==="next/navigation")return {redirect:(url:string):never=>{throw new RedirectSignal(url)},notFound:():never=>{throw new Error("notFound")}};
  return new Proxy({}, {get:(_target,key)=>key==="__esModule"?false:key==="default"?(()=>null):(()=>null)});
 },process,console,Date,Intl,URL,URLSearchParams,Promise,Map,Set,Math,Number,String,Boolean,Object,Array,RegExp,Error},{filename});
 return mod.exports;
}

const financialRoutes=[
 ["scheduled payments","app/app/[businessSlug]/financials/scheduled-payments/page.tsx","default"],
 ["receivables","app/app/[businessSlug]/invoices/receivables/page.tsx","default"],
 ["reconciliation","app/app/[businessSlug]/financials/reconciliation/page.tsx","default"],
 ["billing settings","app/app/[businessSlug]/settings/SettingsContent.tsx","SettingsContent"],
] as const;

test("authenticated manager and employee requests are denied before financial route queries",async()=>{
 for(const actor of ["manager","employee"]){
  for(const [label,file,exportName] of financialRoutes){
   const calls:any[]=[],{workspace}=workspaceFor(actor,calls),page=loadApplicationModule(file,{"@/lib/workspace":workspace,"@/lib/access":{canManageFinancials}})[exportName];
   const input=file.endsWith("SettingsContent.tsx")?{businessSlug:"acme",q:{},section:"billing"}:{params:Promise.resolve({businessSlug:"acme"}),searchParams:Promise.resolve({})};
   await assert.rejects(()=>page(input),RedirectSignal,`${actor} should be denied on ${label}`);
   const financial= calls.filter(c=>c.kind==="select"&&["bookings","invoices","payments","payment_attempts","customer_payment_methods","business_payment_accounts","business_billing_settings","business_subscriptions"].includes(c.table));
   assert.equal(financial.length,0,`${actor} queried restricted information before denial on ${label}`);
  }
 }
});

test("owner and admin scheduled-payment pages still query and render authorized financial data",async()=>{
 for(const actor of ["owner","admin"]){
  const calls:any[]=[],{workspace}=workspaceFor(actor,calls),route=loadApplicationModule("app/app/[businessSlug]/financials/scheduled-payments/page.tsx",{
   "@/lib/workspace":workspace,"@/lib/access":{canManageFinancials},"@/lib/financial/priceBook":{formatCents:(n:number)=>String(n)},
   "../../WorkspaceNav":{WorkspaceNav:()=>null},"./actions":{retryScheduledPayment:async()=>{}},"next/link":{__esModule:true,default:"a"},
  }).default;
  const rendered=await route({params:Promise.resolve({businessSlug:"acme"}),searchParams:Promise.resolve({})});
  assert.ok(rendered);
  assert.ok(calls.some(c=>c.kind==="select"&&c.table==="bookings"));
  assert.ok(calls.some(c=>c.kind==="select"&&c.table==="payments"));
 }
});

test("owner reconciliation uses authorized batched tenant-scoped relation queries",async()=>{
 for(const actor of ["owner","admin"]){
  const calls:any[]=[],{workspace}=workspaceFor(actor,calls,{rows:{
   bookings:[{id:"booking-1",business_id:business.id,booking_number:"B-1",status:"confirmed",total_cents:12000,amount_paid_cents:0,balance_due_cents:12000,stripe_payment_intent_id:null,stripe_checkout_session_id:null,balance_charge_scheduled_for:null,created_at:"2026-12-10T12:00:00.000Z",customer_id:"customer-1",job_id:"job-1"}],
   customers:[{id:"customer-1",business_id:business.id,first_name:"Synthetic",last_name:"Customer",company_name:null}],
   jobs:[{id:"job-1",business_id:business.id,status:"scheduled",starts_at:"2026-12-20T12:00:00.000Z"}],
   booking_items:[{booking_id:"booking-1",rental_date:"2026-12-20"}],
   booking_bundle_selections:[],
  }});
  const page=loadApplicationModule("app/app/[businessSlug]/financials/reconciliation/page.tsx",{
   "@/lib/workspace":workspace,"@/lib/access":{canManageFinancials},
   "@/lib/financial/reconciliationBookings":{loadReconciliationBookings},
   "@/lib/financial/revenueReconciliation":{reconcileBooking,reconciliationSummary},
   "@/lib/financial/priceBook":{formatCents:(n:number)=>`$${(n/100).toFixed(2)}`},
   "@/lib/bookingTime":{dateInTimeZone:()=>"2026-12-14",addDays:(date:string,offset:number)=>{const value=new Date(`${date}T12:00:00Z`);value.setUTCDate(value.getUTCDate()+offset);return value.toISOString().slice(0,10);},zonedDateTimeToUtc:(date:string,time:string)=>new Date(`${date}T${time}:00Z`)},
   "../../WorkspaceNav":{WorkspaceNav:()=>null},"@/components/MetricInfoTooltip":{MetricInfoTooltip:()=>null},
   "@/components/ReconciliationResolution":{ReconciliationResolution:()=>null},
  }).default;
  const tree=await page({params:Promise.resolve({businessSlug:"acme"}),searchParams:Promise.resolve({})});
  const serialized=JSON.stringify(tree);
  assert.match(serialized,/Revenue reconciliation/);
  assert.doesNotMatch(serialized,/temporarily unavailable/);
  for(const table of ["bookings","customers","jobs","booking_items","booking_bundle_selections"]){
   const query=calls.find(call=>call.kind==="select"&&call.table===table);
   assert.ok(query,`${actor} reconciliation should query ${table}`);
   assert.ok(query.selection);
  }
  const bookingQuery=calls.find(call=>call.kind==="select"&&call.table==="bookings");
  assert.doesNotMatch(bookingQuery.selection,/customers\(|jobs\(|booking_items\(|booking_bundle_selections\(/);
  for(const table of ["customers","jobs","booking_bundle_selections"]){
   const query=calls.find(call=>call.kind==="select"&&call.table===table);
   assert.ok(query.filters.some(([method,...args]:any[])=>method==="eq"&&args[0]==="business_id"&&args[1]===business.id),`${table} must be tenant scoped`);
  }
  assert.equal(calls.filter(call=>call.kind==="select"&&["customers","jobs","booking_items","booking_bundle_selections"].includes(call.table)).length,4,"relation reads are batched, not N+1");
 }
});

test("owner, admin and independently verified platform administrator retain financial workspace access",async()=>{
 for(const actor of ["owner","admin","platform"]){
  const calls:any[]=[],adminCalls:any[]=[],adminDb=database("owner",adminCalls),{workspace,session}=workspaceFor(actor,calls,{adminDb});
  const result=await workspace.requireFinancialWorkspace("acme");
  assert.ok(result.business);
  assert.ok(canManageFinancials(result.role));
  assert.equal(result.isPlatformAdmin,actor==="platform");
  if(actor==="platform")assert.equal(result.supabase,adminDb);
  else assert.equal(result.supabase,session);
 }
 for(const actor of ["manager","employee","unverified"]){
  const calls:any[]=[],{workspace}=workspaceFor(actor,calls);
  await assert.rejects(()=>workspace.requireFinancialWorkspace("acme"),RedirectSignal);
 }
 assert.equal(isServonasPlatformAdmin(actors.platform),true);
 assert.equal(isServonasPlatformAdmin(actors.unverified),false);
});

test("tenant membership cannot open another business financial workspace",async()=>{
 const calls:any[]=[],other={...business,id:"business-b",slug:"other",owner_user_id:"other-owner"},{workspace}=workspaceFor("manager",calls,{workspaceBusiness:other,membership:false});
 await assert.rejects(()=>workspace.requireFinancialWorkspace("other"),/notFound/);
 assert.equal(calls.filter(c=>c.kind==="select"&&["bookings","invoices","payments","business_payment_accounts"].includes(c.table)).length,0);
});

test("unauthorized job list and detail responses omit pricing fields",async()=>{
 const managerCalls:any[]=[];
 const listJob={id:"job-secret",business_id:business.id,job_number:7,title:"Synthetic service",status:"scheduled",priority:"normal",starts_at:null,created_at:"2026-01-01",assigned_technician_id:null,is_return_visit:false,total_amount:123456,subtotal:123456};
 const listDb=database("manager",managerCalls,{rows:{jobs:[listJob],customers:[],assignable_technician_directory_v1:[],services:[]}});
 // Page's real server component is invoked with an authenticated manager context and a recording database.
 const listPage=loadApplicationModule("app/app/[businessSlug]/jobs/page.tsx",{"@/lib/workspace":{requireWorkspace:async()=>({supabase:listDb,business,role:"manager"})},"@/lib/access":{canManageCustomers:()=>true,canManageFinancials},"next/link":{__esModule:true,default:"a"},"../WorkspaceNav":{WorkspaceNav:()=>null},"@/lib/jobValidation":{jobPriorities:[],jobStatuses:[]},"@/components/AddJobDrawer":{AddJobDrawer:()=>null}}).default;
 const listTree=await listPage({params:Promise.resolve({businessSlug:"acme"}),searchParams:Promise.resolve({})});
 const listSerialized=JSON.stringify(listTree);
 assert.doesNotMatch(listSerialized,/123456|total_amount|subtotal/);
 assert.ok(managerCalls.some(c=>c.table==="jobs"&&c.selection&&!c.selection.includes("total_amount")));

 const detailCalls:any[]=[],detailDb=database("manager",detailCalls,{jobDetail:{...listJob,status:"completed",description:"Job detail"}});
 const stub=(value:any=()=>null)=>value;
 const detailOverrides:Record<string,any>={
  "@/lib/workspace":{requireWorkspace:async()=>({supabase:detailDb,business,role:"manager"})},"@/lib/access":{canManageCustomers:()=>true,canManageFinancials},
  "next/link":{__esModule:true,default:"a"},"next/navigation":{notFound:()=>{throw new Error("notFound")}},
  "../../WorkspaceNav":{WorkspaceNav:stub()},"../actions":new Proxy({}, {get:()=>async()=>{}}),
  "@/lib/jobStatusTransitions":{availableJobTransitions:()=>[]},"@/lib/smsConsent":{resolveCurrentSmsConsent:()=>({display:"Not set"})},
  "@/lib/bookingManage/existingManageBookingUrl":{existingManageBookingUrl:()=>null},"@/lib/jobMarketingSource":{jobMarketingSource:()=>null,jobMarketingSourceLabels:{},jobMarketingSources:[]},
  "@/lib/bookingManage/fulfillmentProjection":{effectiveFulfillmentRevision:()=>null},"@/lib/financial/operationalPaymentSummary":{normalizeOperationalPaymentSummary:()=>null},
  "@/lib/rentalEquipmentManifestServer":{readAuthorizedRentalManifest:async()=>null},"@/lib/rentalBookingPresentation":{mixedBookingBalance:()=>null,mixedBookingStatus:()=>"",resolveMixedBookingPresentation:()=>null},
  "@/lib/rentalSetupService":{readAcceptedRentalSetup:()=>null},"@/lib/supabaseAdmin":{getSupabaseAdmin:()=>null},
 };
 const detailPage=loadApplicationModule("app/app/[businessSlug]/jobs/[jobId]/page.tsx",detailOverrides).default;
 const detailTree=await detailPage({params:Promise.resolve({businessSlug:"acme",jobId:"job-secret"}),searchParams:Promise.resolve({})});
 const detailSerialized=JSON.stringify(detailTree);
 assert.doesNotMatch(detailSerialized,/123456|total_amount|subtotal_cents|grand_total_cents/);
 assert.doesNotMatch(detailSerialized,/Charge card on file|Confirm charge/);
 const jobsRead=detailCalls.find(c=>c.table==="jobs"&&c.selection?.includes("job_number"));
 assert.ok(jobsRead);
 assert.doesNotMatch(jobsRead.selection,/total_amount|subtotal|tax_amount|discount_amount/);
 assert.ok(detailCalls.some(c=>c.table==="bookings"&&!/total_cents|amount_paid_cents|balance_due_cents|tax_cents/.test(c.selection)));
});

function loadJobActions(deps:Record<string,any>) {
 return loadApplicationModule("app/app/[businessSlug]/jobs/actions.ts",deps);
}

test("manager manual card-on-file charge is rejected before provider and financial mutation",async()=>{
 const calls:any[]=[],{workspace}=workspaceFor("manager",calls,{rows:{jobs:[{id:"job-secret",status:"completed"}]}}),provider={calls:0};
 const action=loadJobActions({
  "next/navigation":{redirect:(url:string):never=>{throw new RedirectSignal(url)}},"next/cache":{revalidatePath:()=>{}},
  "@/lib/workspace":{requireFinancialWorkspace:workspace.requireFinancialWorkspace,requireWorkspaceCapability:workspace.requireWorkspaceCapability},
  "@/lib/access":{canManageCustomers:(role:string)=>role==="owner"||role==="admin"||role==="manager"||role==="platform_admin",canManageFinancials},
  "@/lib/financial/recurringBilling":{processCompletedJobBilling:async()=>{provider.calls++;return {ok:true,action:"paid"}}},
 });
 await assert.rejects(()=>action.chargeCompletedJobCardOnFile("acme","job-secret"),RedirectSignal);
 assert.equal(provider.calls,0,"manager reached payment processor");
 assert.equal(calls.filter(c=>c.kind==="mutation").length,0,"manager caused financial mutation");
});

test("employee cash/check collection grant cannot authorize card-on-file charging",async()=>{
 const calls:any[]=[],{workspace}=workspaceFor("collector",calls,{rows:{jobs:[{id:"job-secret",status:"completed"}],technician_profiles:[{can_collect_cash_check:true}]}}),provider={calls:0};
 const action=loadJobActions({"next/navigation":{redirect:(url:string):never=>{throw new RedirectSignal(url)}},"next/cache":{revalidatePath:()=>{}},"@/lib/workspace":{requireFinancialWorkspace:workspace.requireFinancialWorkspace,requireWorkspaceCapability:workspace.requireWorkspaceCapability},"@/lib/access":{canManageCustomers:(role:string)=>role==="owner"||role==="admin"||role==="manager"||role==="platform_admin",canManageFinancials},"@/lib/financial/recurringBilling":{processCompletedJobBilling:async()=>{provider.calls++;return {ok:true,action:"paid"}}}});
 await assert.rejects(()=>action.chargeCompletedJobCardOnFile("acme","job-secret"),RedirectSignal);
 assert.equal(provider.calls,0,"employee collection permission reached card processor");
 assert.equal(calls.filter(c=>c.kind==="mutation").length,0,"employee collection permission caused card mutation");
});

test("receivables and scheduled-payment manual balance actions reject manager and employee collection grant",async()=>{
 const entrypoints=[
  ["app/app/[businessSlug]/invoices/receivables/actions.ts","chargeBookingBalanceNow"],
  ["app/app/[businessSlug]/financials/scheduled-payments/actions.ts","retryScheduledPayment"],
 ] as const;
 for(const actor of ["manager","collector"]){
  for(const [file,exportName] of entrypoints){
   const calls:any[]=[],{workspace}=workspaceFor(actor,calls,{rows:{bookings:[{id:"booking-secret",job_id:"job-secret",status:"confirmed",balance_due_cents:5000,final_payment_authorized_at:"2026-01-01",stripe_customer_id:"cus_test",stripe_payment_method_id:"pm_test",customers:{first_name:"Test",last_name:"Customer"}}],jobs:[{id:"job-secret",status:"completed"}],technician_profiles:[{can_collect_cash_check:true}]}}),provider={calls:0};
   const entry=loadApplicationModule(file,{"next/navigation":{redirect:(url:string):never=>{throw new RedirectSignal(url)}},"@/lib/workspace":workspace,"@/lib/access":{canManageFinancials},"@/lib/financial/recurringBilling":{processCompletedJobBilling:async()=>{provider.calls++;return {ok:true,action:"paid"}}}});
   await assert.rejects(()=>entry[exportName]("acme",exportName==="retryScheduledPayment"?"booking-secret":"booking-secret"),RedirectSignal,`${actor} should be denied at ${exportName}`);
   assert.equal(provider.calls,0,`${actor} reached provider through ${exportName}`);
   assert.equal(calls.filter(c=>c.kind==="select"&&["bookings","invoices","payments"].includes(c.table)).length,0,`${actor} read financial rows through ${exportName}`);
  }
 }
});

test("owners and admins retain authorized receivables and scheduled-payment charge actions",async()=>{
 for(const actor of ["owner","admin"]){
  for(const [file,exportName] of [["app/app/[businessSlug]/invoices/receivables/actions.ts","chargeBookingBalanceNow"],["app/app/[businessSlug]/financials/scheduled-payments/actions.ts","retryScheduledPayment"]] as const){
   const calls:any[]=[],provider={calls:0},{workspace}=workspaceFor(actor,calls,{rows:{bookings:[{id:"booking-secret",job_id:"job-secret",status:"confirmed",balance_due_cents:5000,final_payment_authorized_at:"2026-01-01",stripe_customer_id:"cus_test",stripe_payment_method_id:"pm_test",customers:{first_name:"Test",last_name:"Customer"}}],jobs:[{id:"job-secret",status:"completed"}],invoices:[{id:"invoice-test"}],payments:[]}});
   const entry=loadApplicationModule(file,{"next/navigation":{redirect:(url:string):never=>{throw new RedirectSignal(url)}},"@/lib/workspace":workspace,"@/lib/access":{canManageFinancials},"@/lib/financial/recurringBilling":{processCompletedJobBilling:async()=>{provider.calls++;return {ok:true,action:"paid"}}}});
   await assert.rejects(()=>entry[exportName]("acme","booking-secret"),RedirectSignal);
   assert.equal(provider.calls,1,`${actor} authorized ${exportName} did not reach mocked payment boundary`);
   assert.ok(calls.some(c=>c.kind==="rpc"&&c.name==="reschedule_booking_balance_charge")||exportName==="retryScheduledPayment");
  }
 }
});

test("authorized owner and admin retain manual charge path while automated billing worker remains system-scoped",async()=>{
 for(const actor of ["owner","admin"]){
  const calls:any[]=[],provider={calls:0},db=database(actor,calls,{rows:{jobs:[{id:"job-secret",status:"completed"}]}});
  const action=loadJobActions({"next/navigation":{redirect:(url:string):never=>{throw new RedirectSignal(url)}},"next/cache":{revalidatePath:()=>{}},"@/lib/workspace":{requireFinancialWorkspace:async()=>({supabase:db,business,role:actor})},"@/lib/access":{canManageCustomers:(role:string)=>role==="owner"||role==="admin"||role==="manager"||role==="platform_admin",canManageFinancials},"@/lib/financial/recurringBilling":{processCompletedJobBilling:async()=>{provider.calls++;return {ok:true,action:"paid"}}}});
  await assert.rejects(()=>action.chargeCompletedJobCardOnFile("acme","job-secret"),RedirectSignal);
  assert.equal(provider.calls,1,`${actor} authorized call should reach the mocked billing boundary`);
 }
 const cronCalls:any[]=[],cronDb=database("owner",cronCalls);
 const cron=loadApplicationModule("app/api/cron/financial/route.ts",{"next/server":{NextResponse:{json:(body:any,init?:any)=>({body,status:init?.status??200})}},"@/lib/supabaseAdmin":{getSupabaseAdmin:()=>cronDb},"@/lib/communications/invoiceEmailService":{sendInvoiceFinancialEmail:async()=>{}},"@/lib/twilio/messageUsage":{reconcileTenantMessageUsage:async()=>({}),calculateClosedMessagingPeriods:async()=>({})},"@/lib/cronAuth":{isAuthorizedCronRequest:()=>true}});
 const response=await cron.GET(new Request("http://localhost/api/cron/financial"));
 assert.equal(response.status,200);
 assert.equal(response.body.scheduledBalancesProcessed,0);
 assert.ok(cronCalls.some(c=>c.kind==="rpc"&&c.name==="expire_due_assisted_payment_requests"));
 assert.equal(cronCalls.filter(c=>c.kind==="mutation"&&c.table==="payments").length,0);
});
