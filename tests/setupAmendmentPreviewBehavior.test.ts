import {test} from "node:test";
import assert from "node:assert/strict";
import {previewBookingItemAmendment} from "../lib/bookingManage/amendmentPreview.ts";
import {quoteSetupServiceSelection,setupServiceSelectionSnapshot} from "../lib/rentalSetupService.ts";
import {setupProposalFingerprint} from "../lib/bookingManage/setupProposalFingerprint";

const businessId="39000000-0000-4000-8000-000000000001",bookingId="39000000-0000-4000-8000-000000000002";
const table="39000000-0000-4000-8000-000000000003",chair="39000000-0000-4000-8000-000000000004";
const equipment=[{inventoryItemId:table,category:"tables",quantity:4},{inventoryItemId:chair,category:"chairs",quantity:24}];
const rule={enabled:true,name:"Setup and teardown",description:null,minimumChargeCents:1500,pricesByCategory:{tables:300,chairs:50},productOverrides:{}};
const actor={userId:"staff",role:"owner" as const};

function fixture(input:{selected?:string[];paid?:number;automatic?:boolean;serviceCode?:string}={}){
 const selected=input.selected??[],setup=selected.length?quoteSetupServiceSelection(rule,{equipment,selectedProductIds:selected}):null;
 const setupSnapshot=setup?setupServiceSelectionSnapshot(rule,setup):undefined;
 const setupLines=setup?.selectedProducts.map(row=>({id:`rental_setup_service:product:${row.inventoryItemId}`,amountCents:row.quantity*row.unitRateCents,discountCents:0,taxCents:0,taxable:true,discountEligible:true}))??[];
 if(setup?.minimumChargeAdjustmentCents)setupLines.push({id:"rental_setup_service:minimum",amountCents:setup.minimumChargeAdjustmentCents,discountCents:0,taxCents:0,taxable:true,discountEligible:true});
 const fee=setup?.feeCents??0;
 const booking={id:bookingId,business_id:businessId,customer_id:"customer",status:"pending_payment",updated_at:"2026-12-15T20:00:00Z",rental_starts_at:"2027-03-16T09:00:00Z",rental_ends_at:"2027-03-16T17:00:00Z",delivery_address:"100 Test Way",delivery_city:"Phoenix",delivery_state:"AZ",delivery_zip:"85001",subtotal_cents:10000+fee,discount_cents:0,tax_cents:0,delivery_fee_cents:0,total_cents:10000+fee,amount_paid_cents:input.paid??0,refunded_cents:0,discount_code:null,discount_snapshot:null,balance_due_cents:10000+fee-(input.paid??0),tax_snapshot:{version:1,settings:{taxEnabled:Boolean(input.automatic),calculationMethod:input.automatic?"automatic":"manual",displayMode:"exclusive",defaultInvoiceItemTaxable:true,manualTaxRateBasisPoints:0},customerExempt:false,lines:[{id:"rental",amountCents:10000,discountCents:0,taxCents:0,taxable:true,discountEligible:true},...setupLines],...(setupSnapshot?{setupService:setupSnapshot}:{})},booking_items:equipment.map(row=>({inventory_item_id:row.inventoryItemId,quantity:row.quantity,unit_price_cents:0,operator_charge_cents:0,inventory_items:{category:row.category}}))};
 const values:Record<string,unknown>={bookings:booking,booking_settings:{timezone:"America/Phoenix",rental_deposit_percent:0},rental_setup_service_settings:{enabled:true,service_name:rule.name,service_description:null,minimum_charge_cents:1500,prices_by_category:rule.pricesByCategory,product_overrides:{},taxable:true,tax_code:null},business_billing_settings:{default_service_stripe_tax_code:input.serviceCode??null},business_payment_accounts:{provider_account_id:"acct_test"}};
 const db={from:(name:string)=>({select:()=>({eq(){return this;},maybeSingle:async()=>({data:values[name]??null,error:null})})})};
 return db;
}

test("booking #152 quantities produce $15, $15 and $24 non-mutating setup previews",async()=>{
 for(const [selection,expected] of [[[table],1500],[[chair],1500],[[table,chair],2400]] as const){
  const result=await previewBookingItemAmendment(fixture(),{businessId,bookingId,items:[],setupProductIds:[...selection],actor});
  assert.equal(result.setupAmendment?.feeDifferenceCents,expected);
  assert.equal(result.newTotals.total_cents,10000+expected);
  assert.equal(result.proposedTaxSnapshot.version,2);
 }
});

test("unpaid, partially paid, fully paid, and removal previews retain collected amounts",async()=>{
 for(const paid of [0,5000,10000]){
  const result=await previewBookingItemAmendment(fixture({paid}),{businessId,bookingId,items:[],setupProductIds:[table],actor});
  assert.equal(result.booking.amount_paid_cents,paid);
  assert.equal(result.newTotals.balance_due_cents,11500-paid);
 }
 const removed=await previewBookingItemAmendment(fixture({selected:[table,chair]}),{businessId,bookingId,items:[],setupProductIds:[],actor});
 assert.equal(removed.setupAmendment?.feeDifferenceCents,-2400);
 assert.equal(removed.newTotals.total_cents,10000);
 assert.equal(removed.proposedTaxSnapshot.setupService.selected,false);
});

test("automatic-tax setup previews fail closed while shared tax classification is unavailable",async()=>{
 await assert.rejects(previewBookingItemAmendment(fixture({automatic:true}),{businessId,bookingId,items:[],setupProductIds:[table],actor}),/Stripe Tax classification is missing/);
});

test("automatic-tax setup amendment inherits the shared service default without rewriting accepted rental components",async()=>{
 let providerLines:any[]=[];
 const result=await previewBookingItemAmendment(fixture({automatic:true,serviceCode:"txcd_10000000"}),{businessId,bookingId,items:[],setupProductIds:[table],actor},()=>async submitted=>{providerLines=submitted;return {calculationId:"amendment_tax",lines:submitted.map(line=>({id:line.id,taxCents:124}))};});
 assert.equal(providerLines[0].id,"rental_setup_service:product:"+table);
 assert.equal(providerLines[0].taxCode,"txcd_10000000");
 assert.equal(result.proposedTaxSnapshot.calculationId,"amendment_tax");
 assert.equal(result.proposedTaxSnapshot.lines.find((line:any)=>line.id==="rental")?.amountCents,10000);
});

test("fresh automatic-tax calculations from the real preview produce equivalent proposal terms",async()=>{
 let calculation=0;
 const factory=()=>async (lines:any[])=>{
  const id=`taxcalc_${++calculation}`;
  return {calculationId:id,metadata:{connectedAccountId:"acct_test",expires_at:Math.floor(Date.now()/1000)+1800+calculation},
   lines:lines.map(line=>({id:line.id,taxCents:line.id.endsWith(":minimum")?25:100,
    metadata:{id:`taxline_${id}_${line.id}`,calculation:id,tax_breakdown:[{amount:line.id.endsWith(":minimum")?25:100,taxability_reason:"standard_rated",jurisdiction:{state:"AZ"},tax_rate_details:{percentage_decimal:"8.3"}}]}}))};
 };
 const args={businessId,bookingId,items:[],setupProductIds:[table],actor};
 const first=await previewBookingItemAmendment(fixture({automatic:true,serviceCode:"txcd_10000000"}),args,factory as any);
 const second=await previewBookingItemAmendment(fixture({automatic:true,serviceCode:"txcd_10000000"}),args,factory as any);
 const fingerprint=(value:typeof first)=>setupProposalFingerprint({businessId,bookingId,base:value.booking.updated_at,
  proposedSetup:value.proposedSetupSnapshot,originalFinancial:{tax_snapshot:value.booking.tax_snapshot,amount_paid_cents:value.booking.amount_paid_cents,total_cents:value.booking.total_cents},
  proposedFinancial:value.newTotals,proposedTaxSnapshot:value.proposedTaxSnapshot});
 assert.notEqual(first.proposedTaxSnapshot.calculationId,second.proposedTaxSnapshot.calculationId);
 assert.equal(fingerprint(first),fingerprint(second));
 assert.equal(first.newTotals.total_cents,second.newTotals.total_cents);
});
