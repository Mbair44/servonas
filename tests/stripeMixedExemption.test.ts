import test from 'node:test';
import assert from 'node:assert/strict';
import {bookingTaxProvider} from '../lib/bookingTaxProvider.ts';
import {calculateBookingTax} from '../lib/bookingTax.ts';

const address={line1:'1 Main',city:'Gilbert',state:'AZ',postal_code:'85296',country:'US'};
const settings={taxEnabled:true,calculationMethod:'automatic' as const,displayMode:'exclusive' as const,manualTaxRateBasisPoints:0,defaultInvoiceItemTaxable:true};
const lines=[
 {id:'rental',amountCents:8000,taxable:true,taxCode:'txcd_99999999'},
 {id:'setup:table',amountCents:600,taxable:true,taxCode:'txcd_20020018'},
 {id:'setup:chair',amountCents:1200,taxable:true,taxCode:'txcd_20020018'},
];
function fake(reason:string|undefined='product_exempt',options:{wrongTotal?:boolean;wrongReference?:boolean;wrongCode?:boolean;noBreakdown?:boolean}={}){
 let submitted:any,expanded:any;
 const client={tax:{calculations:{
  create:async(body:any)=>{submitted=body;return {id:'calc',amount_total:options.wrongTotal?1:10464,tax_amount_exclusive:664,tax_amount_inclusive:0,tax_breakdown:[{taxability_reason:'product_exempt'}]};},
  listLineItems:async function*(_id:string,params:any,opts:any){
   expanded=params;
   assert.equal(opts.stripeAccount,'acct_tenant');
   for(const line of lines)yield {reference:options.wrongReference?'unknown':line.id,amount:line.amountCents,tax_code:options.wrongCode?'txcd_wrong':line.taxCode,amount_tax:line.id==='rental'?664:0,...(!options.noBreakdown?{tax_breakdown:[{taxability_reason:line.id==='rental'?'standard_rated':reason}]}:{})};
  },
 }}};
 return {provider:bookingTaxProvider('acct_tenant',address,'exclusive',()=>client as never),submitted:()=>submitted,expanded:()=>expanded};
}
test('mixed $80 rental and $18 setup uses individual expanded exemptions and reconciles',async()=>{
 const f=fake();
 const quote=await calculateBookingTax({lines,delivery:{id:'delivery',amountCents:0,taxable:false},discountCents:0,settings,exempt:false,depositPercent:50,depositExcludedLineIds:new Set(['setup:table','setup:chair'])},f.provider);
 assert.deepEqual(f.expanded().expand,['data.tax_breakdown']);
 assert.deepEqual(f.submitted().line_items.map((l:any)=>[l.amount,l.tax_code]),[[8000,'txcd_99999999'],[600,'txcd_20020018'],[1200,'txcd_20020018']]);
 assert.equal(quote.taxCents,664);assert.equal(quote.totalCents,10464);
 // Only rental principal is eligible for the 50% deposit; all tax is deferred.
 assert.equal(quote.depositCents,4000);assert.equal(quote.remainingBalanceCents,6464);
 assert.equal(quote.depositCents+quote.remainingBalanceCents,quote.totalCents);
 assert.equal((quote.snapshot.providerMetadata as any).classificationWarnings.length,2);
});
test('aggregate exemption cannot excuse missing, unsupported or non-collecting line evidence',async()=>{
 for(const reason of ['not_collecting','not_supported','unknown',undefined]){
  const f=fake(reason,{noBreakdown:reason===undefined});
  await assert.rejects(f.provider(lines),/zero booking tax/);
 }
});
test('rejects mismatched references, codes, amounts and missing classifications',async()=>{
 for(const options of [{wrongTotal:true},{wrongReference:true},{wrongCode:true}])await assert.rejects(fake('product_exempt',options).provider(lines),/incomplete|reconcile/);
 await assert.rejects(fake().provider([{...lines[0],taxCode:null}]),/explicit classifications/);
});
