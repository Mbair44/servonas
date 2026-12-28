import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";

const actions:Record<string,Record<string,"ordinary"|"administration">>={
 "estimates/property-measurements/actions.ts":{savePropertyMeasurement:"ordinary"},
 "jobs/actions.ts":{saveJobAddon:"ordinary",removeJobAddon:"ordinary",saveJobAddonCatalog:"ordinary",chargeCompletedJobCardOnFile:"ordinary"},
 "estimates/actions.ts":Object.fromEntries(["createEstimate","updateEstimate","sendEstimate","resendEstimateEmail","reviseEstimate","voidEstimate","duplicateEstimate","convertEstimateToJob","convertEstimateToInvoice"].map(n=>[n,"ordinary"])),
 "invoices/actions.ts":Object.fromEntries(["createMixedBookingInvoice","createIndividualSetupInvoice","createInvoice","updateInvoice","sendInvoice","resendInvoice","duplicateInvoice","voidInvoice","refundInvoicePayment"].map(n=>[n,"ordinary"]).concat(["recordOfflinePayment","voidOfflinePayment"].map(n=>[n,"administration"]))) as Record<string,"ordinary"|"administration">,
 "price-book/actions.ts":Object.fromEntries(["createPriceBookItem","updatePriceBookItem","setPriceBookItemArchived","duplicatePriceBookItem","updateCatalogService","createPriceBookCategory","updatePriceBookCategory","archivePriceBookCategory"].map(n=>[n,"ordinary"])),
 "financials/reconciliation/actions.ts":Object.fromEntries(["cancelReconciliationBooking","documentReconciliationException","verifyReconciliationStripePayment","resolveMixedRecovery"].map(n=>[n,"ordinary"])),
 "financials/scheduled-payments/actions.ts":{retryScheduledPayment:"ordinary"},
 "financials/refunds/actions.ts":{submitRefundReview:"administration"},
 "invoices/receivables/actions.ts":{rescheduleBookingBalance:"ordinary",chargeBookingBalanceNow:"ordinary"},
};
function load(path:string){
 const calls:string[]=[];
 const denied=new Error("synthetic authorization denied");
 const guard=(name:string)=>async()=>{calls.push(name);throw denied;};
 const workspace={requireFinancialWorkspaceCapability:guard("ordinary"),requireFinancialWorkspace:guard("ordinary"),requireFinancialAdministrationCapability:guard("administration")};
 // Any accidental dependency invocation before authorization fails the test.
 const unused=new Proxy(function(){throw new Error("Dependency invoked before authorization");},{
  get(_target,key){if(key==="__esModule")return true;return unused;},
 });
 const source=readFileSync(`app/app/[businessSlug]/${path}`,"utf8");
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports:Record<string,unknown>={};
 runInNewContext(code,{exports,require:(name:string)=>name==="@/lib/workspace"?workspace:unused,
  FormData,URL,Date,console,Promise,Number,String,Boolean,Math,JSON,RegExp});
 return {exports,calls,denied};
}
for(const [path,entries] of Object.entries(actions)){
 test(`financial actions deny before effects in ${path}`,async()=>{
  const loaded=load(path);
  for(const [name,kind] of Object.entries(entries)){
   loaded.calls.length=0;
   const action=loaded.exports[name] as (...args:unknown[])=>Promise<unknown>;
   assert.equal(typeof action,"function",name);
   const form=new FormData();
   await assert.rejects(()=>action("tenant",form,form,form,form),error=>error===loaded.denied,name);
   assert.deepEqual(loaded.calls,[kind],name);
  }
 });
}

test("Stripe and billing settings reject a financially granted manager before provider access",async()=>{
 const {canManageBusiness}=await import("../lib/access");
 const redirected=new Error("denied redirect"),calls:string[]=[];
 const context={business:{id:"tenant"},role:"manager",user:{id:"user"}};
 const workspace={requireWorkspace:async()=>context,requireWorkspaceCapability:async()=>context,
  requireFinancialWorkspace:async()=>context,requireFinancialWorkspaceCapability:async()=>context};
 const unused=new Proxy(function(){throw new Error("Provider or database accessed before admin check");},{
  get(_target,key){if(key==="__esModule")return true;return unused;},
 });
 const modules:Record<string,unknown>={
  "@/lib/workspace":workspace,"@/lib/access":{canManageBusiness},
  "next/navigation":{redirect:()=>{calls.push("redirect");throw redirected;}},
 };
 const source=readFileSync("app/app/[businessSlug]/settings/actions.ts","utf8");
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports:Record<string,unknown>={};
 runInNewContext(code,{exports,require:(name:string)=>modules[name]??unused,FormData,URL,Date,console,Promise,Number,String,Boolean,Math,JSON,RegExp});
 for(const name of ["syncStripeTaxSettings","updateInvoicePaymentOptions","updateTaxSettings","connectStripe","viewStripeAccount","refreshStripeStatus","disconnectStripe"]){
  calls.length=0;
  const action=exports[name] as (...args:unknown[])=>Promise<unknown>;
  assert.equal(typeof action,"function",name);
  await assert.rejects(()=>action("tenant",new FormData()),error=>error===redirected,name);
  assert.deepEqual(calls,["redirect"],name);
 }
});
