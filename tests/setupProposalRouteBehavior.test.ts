import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {createHash} from "node:crypto";
import {setupProposalFingerprint} from "../lib/bookingManage/setupProposalFingerprint";
import {canonicalJson} from "../lib/financial/amendmentQuote";

const source=readFileSync(new URL("../app/api/workspace/[businessSlug]/amendments/setup-proposal/route.ts",import.meta.url),"utf8");
const table="39000000-0000-4000-8000-000000000001";
function preview(calculationId:string,taxCents=125,automatic=true){
 const providerDetails={id:`line_${calculationId}`,calculation:calculationId,tax_breakdown:[{amount:taxCents,taxability_reason:"standard_rated",jurisdiction:{state:"AZ"},tax_rate_details:{percentage_decimal:"8.3"}}]};
 const selectedProducts=[{inventoryItemId:table,quantity:4,unitRateCents:300}];
 const setup={version:2,serviceId:"rental_setup_service",selected:true,feeCents:1500,selectedProducts,
  invoiceLineAllocations:[{id:`rental_setup:${table}:0`,productId:table,quantity:4,grossCents:1200,discountCents:0,netCents:1200,taxCents,taxProviderMetadata:providerDetails}]};
 return {booking:{id:"booking",business_id:"tenant",updated_at:"2026-12-16T20:00:00Z",subtotal_cents:10000,discount_cents:0,delivery_fee_cents:0,tax_cents:0,total_cents:10000,amount_paid_cents:0,balance_due_cents:10000,refunded_cents:0,tax_snapshot:{version:1,lines:[{id:"rental",amountCents:10000,taxCents:0}]}},
  setupAmendment:{acceptanceRequired:true,original:{feeCents:0,minimumChargeAdjustmentCents:0},proposed:{feeCents:1500,rawServiceSubtotalCents:1200,minimumChargeAdjustmentCents:300,selectedProducts},feeDifferenceCents:1500,rawDifferenceCents:1200,minimumAdjustmentDifferenceCents:300},
  oldTotals:{subtotal_cents:10000,discount_cents:0,tax_cents:0,total_cents:10000,balance_due_cents:10000},
  newTotals:{subtotal_cents:11500,discount_cents:0,tax_cents:taxCents,total_cents:11500+taxCents,balance_due_cents:11500+taxCents},
  requiredPaymentCents:0,remainingBalanceCents:11500+taxCents,eligibleRefundCents:0,
  pricingSnapshot:{taxDeltaCents:taxCents,discount_snapshot:null},proposedSetupSnapshot:setup,
  proposedTaxSnapshot:{version:2,settings:{taxEnabled:true,calculationMethod:automatic?"automatic":"manual",displayMode:"exclusive"},customerExempt:false,
   calculationId,calculatedAt:new Date().toISOString(),providerMetadata:{expires_at:Date.now()/1000+1800},setupService:setup,
   lines:[{id:"rental",amountCents:10000,discountCents:0,taxCents:0},{id:`rental_setup_service:product:${table}`,amountCents:1500,discountCents:0,taxCents,taxableBasisCents:1500,taxable:true,taxCode:"txcd_10000000",providerDetails}]}};
}

test("automatic-tax preview saves equivalent terms with fresh authoritative calculation evidence",async()=>{
 let role="owner",call=0,changedTax=false,changedBooking=false,manual=false;
 const persisted:Record<string,unknown>[]=[];
 const db={rpc:async(name:string,args:Record<string,unknown>)=>{
  assert.equal(name,"create_ticket39_setup_amendment_proposal");persisted.push(args);
  return {data:[{amendment_id:"amendment",revision_id:"revision"}],error:null};
 }};
 const modules:Record<string,unknown>={
  "node:crypto":{createHash},"next/server":{NextResponse:{json:(value:unknown,init?:ResponseInit)=>Response.json(value,init)}},
  "@/lib/access":{canManageBusiness:()=>true},
  "@/lib/workspace":{requireWorkspace:async()=>({business:{id:"tenant"},role,user:{id:"owner"}})},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>db},
  "@/lib/bookingManage/amendmentPreview":{previewBookingItemAmendment:async()=>{
   call++;const result=preview(`taxcalc_${call}`,changedTax?126:125,!manual);
   if(changedBooking)result.booking.updated_at="2026-12-16T20:01:00Z";
   return result;
  }},
  "@/lib/rentalSetupService":{readAcceptedRentalSetup:()=>null},
  "@/lib/bookingManage/setupAmendmentExecutionGates":{setupAmendmentCommitEnabled:()=>false},
  "@/lib/bookingManage/setupProposalFingerprint":{setupProposalFingerprint},
  "@/lib/financial/amendmentQuote":{canonicalJson},
 };
 const exports:Record<string,any>={};
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
  {exports,require:(name:string)=>modules[name]});
 const post=async(action:string,fingerprint?:string)=>exports.POST(new Request("https://example.test/setup-proposal",{method:"POST",body:JSON.stringify({action,bookingId:"booking",setupProductIds:[table],previewFingerprint:fingerprint})}),{params:Promise.resolve({businessSlug:"tenant"})}) as Promise<Response>;
 const first=await post("preview");assert.equal(first.status,200);
 const shown=await first.json();
 const saved=await post("save",shown.previewFingerprint);assert.equal(saved.status,200);
 assert.equal(persisted.length,1);
 assert.equal((persisted[0].p_tax_snapshot as {calculationId:string}).calculationId,"taxcalc_2");
 assert.equal(persisted[0].p_financial_fingerprint,shown.previewFingerprint);
 const next=await post("preview"),nextShown=await next.json();changedTax=true;
 assert.equal((await post("save",nextShown.previewFingerprint)).status,409);
 assert.equal(persisted.length,1);
 changedTax=false;const stale=await post("preview"),staleShown=await stale.json();changedBooking=true;
 assert.equal((await post("save",staleShown.previewFingerprint)).status,409);
 assert.equal(persisted.length,1);
 role="manager";assert.equal((await post("preview")).status,403);
 role="owner";changedBooking=false;manual=true;
 const manualPreview=await post("preview"),manualShown=await manualPreview.json();
 assert.equal((await post("save",manualShown.previewFingerprint)).status,200);
 assert.equal(persisted.length,2);
});
