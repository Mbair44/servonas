import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculateBookingTax,type BookingTaxProvider} from '../lib/bookingTax.ts';
import {bookingTaxProvider} from '../lib/bookingTaxProvider.ts';
import type {BusinessTaxSettings} from '../lib/financial/tax.ts';

const settings:BusinessTaxSettings={taxEnabled:true,calculationMethod:'automatic',manualTaxRateBasisPoints:620,displayMode:'exclusive',defaultInvoiceItemTaxable:true};
const fixture=()=>({lines:[{id:'rental',amountCents:18500,taxable:true,taxCode:'txcd_99999999'}],discountCents:5000,delivery:{id:'delivery',amountCents:10000,taxable:false,taxCode:'txcd_99999999'},settings:{...settings},exempt:false,depositPercent:50});
// Provider rate is deliberately different from the configured manual rate.
const provider:BookingTaxProvider=async lines=>({calculationId:'taxcalc_test',lines:lines.map(line=>({id:line.id,taxCents:Math.round(line.amountCents*.08),metadata:{jurisdiction:'fixture'}}))});
test('production regression: automatic provider receives $135 rental and no taxable delivery',async()=>{
 let received:unknown;
 const result=await calculateBookingTax(fixture(),async lines=>{received=lines;return provider(lines);});
 assert.deepEqual(received,[{id:'rental',amountCents:13500,taxable:true,taxCode:'txcd_99999999',discountCents:5000}]);
 assert.equal(result.taxableSubtotalCents,13500);assert.equal(result.taxCents,1080);
 assert.equal(result.totalCents,24580);assert.equal(result.depositCents,11750);assert.equal(result.remainingBalanceCents,12830);
 assert.equal(result.snapshot.lines[1].taxCents,0);assert.equal(result.snapshot.calculationId,'taxcalc_test');
});
test('rental with no discount',async()=>{const input=fixture();input.discountCents=0;const r=await calculateBookingTax(input,provider);assert.equal(r.taxableSubtotalCents,18500);assert.equal(r.taxCents,1480);});
test('taxable delivery is included once, after rental discount',async()=>{const input=fixture();input.delivery.taxable=true;const r=await calculateBookingTax(input,provider);assert.equal(r.taxableSubtotalCents,23500);assert.equal(r.taxCents,1880);assert.equal(r.totalCents,25380);});
test('order-wide discount is allocated across rental and delivery before tax',async()=>{const input={...fixture(),discountCents:5700,discountIncludesDelivery:true};input.delivery.taxable=true;const received:any[]=[];const r=await calculateBookingTax(input,async lines=>{received.push(...lines);return provider(lines);});assert.deepEqual(received.map(line=>[line.id,line.amountCents]),[["rental",14800],["delivery",8000]]);assert.equal(r.discountCents,5700);assert.equal(r.taxableSubtotalCents,22800);assert.equal(r.taxCents,1824);assert.equal(r.totalCents,24624);assert.equal(r.snapshot.lines.find(line=>line.id==='delivery')?.discountCents,2000);});
test('item-only discount leaves delivery outside the discount base',async()=>{const input=fixture();input.discountCents=5700;const r=await calculateBookingTax(input,provider);assert.equal(r.discountCents,5700);assert.equal(r.snapshot.lines.find(line=>line.id==='delivery')?.discountCents,0);assert.equal(r.totalCents,23824);});
test('explicitly nontaxable rental is excluded',async()=>{const input=fixture();input.lines[0].taxable=false;const r=await calculateBookingTax(input,async()=>{throw Error('must not call');});assert.equal(r.taxCents,0);assert.equal(r.totalCents,23500);});
test('exempt customer bypasses provider even for taxable delivery',async()=>{const input=fixture();input.exempt=true;input.delivery.taxable=true;const r=await calculateBookingTax(input,async()=>{throw Error('must not call');});assert.equal(r.taxCents,0);assert.equal(r.snapshot.customerExempt,true);});
test('disabled tax bypasses provider',async()=>{const input=fixture();input.settings.taxEnabled=false;const r=await calculateBookingTax(input,async()=>{throw Error('must not call');});assert.equal(r.taxCents,0);});
test('manual mode uses manual rate, never provider',async()=>{const input=fixture();input.settings.calculationMethod='manual';const r=await calculateBookingTax(input,async()=>{throw Error('must not call');});assert.equal(r.taxCents,837);assert.equal(r.totalCents,24337);assert.equal(r.depositCents+r.remainingBalanceCents,r.totalCents);});
test('automatic failure never substitutes 620 bps or zero tax',async()=>{await assert.rejects(calculateBookingTax(fixture(),async()=>{throw Error('provider unavailable');}),/provider unavailable/);await assert.rejects(calculateBookingTax(fixture(),async()=>({calculationId:'c',lines:[]})),/incomplete/);});
test('a verified zero automatic calculation retains its provider evidence',async()=>{
 const result=await calculateBookingTax(fixture(),async lines=>({calculationId:'zero',lines:lines.map(line=>({id:line.id,taxCents:0}))}));
 assert.equal(result.taxCents,0);
 assert.equal(result.snapshot.calculationId,'zero');
 assert.equal(result.taxableSubtotalCents,13500);
});
test('rejects extra results and duplicate tax references',async()=>{
 await assert.rejects(calculateBookingTax(fixture(),async lines=>({
  calculationId:'calc',lines:[...lines.map(line=>({id:line.id,taxCents:0})),{id:'unexpected',taxCents:100}],
 })),/incomplete/);
 const input=fixture();
 input.lines.push({...input.lines[0]});
 await assert.rejects(calculateBookingTax(input,provider),/Duplicate booking tax lines/);
});
test('manual inclusive tax is extracted, not charged twice',async()=>{const input=fixture();input.settings.calculationMethod='manual';input.settings.displayMode='inclusive';const r=await calculateBookingTax(input,provider);assert.equal(r.totalCents,23500);assert.equal(r.taxCents,Math.round(13500*620/10620));});
test('mixed eligibility discounts allocate all cents once',async()=>{const input=fixture();input.lines=[{id:'a',amountCents:101,taxable:true,taxCode:'txcd_99999999'},{id:'b',amountCents:102,taxable:false,taxCode:''}];input.discountCents=101;input.delivery.amountCents=0;const r=await calculateBookingTax(input,provider);assert.equal(r.snapshot.lines.reduce((sum,line)=>sum+line.discountCents,0),101);assert.equal(r.taxableSubtotalCents,51);});
test('pay later has zero deposit and full final balance',async()=>{const input=fixture();input.depositPercent=0;const r=await calculateBookingTax(input,provider);assert.equal(r.depositCents,0);assert.equal(r.remainingBalanceCents,r.totalCents);});
test('changing settings for later quotes does not mutate saved snapshots',async()=>{const input=fixture();const r=await calculateBookingTax(input,provider);const saved=JSON.stringify(r);input.settings.manualTaxRateBasisPoints=900;await calculateBookingTax(input,provider);assert.equal(JSON.stringify(r),saved);});
test('Stripe adapter sends discounted amounts, connected account, and reads all result pages',async()=>{
 let request:unknown,options:unknown;
 const client={tax:{calculations:{create:async (body:unknown,opts:unknown)=>{request=body;options=opts;return {id:'c',amount_total:14580,tax_amount_exclusive:1080,tax_amount_inclusive:0,tax_breakdown:[],expires_at:123};},listLineItems:async function*(){yield {reference:'rental',amount:13500,tax_code:'txcd_99999999',amount_tax:1080,tax_breakdown:[{jurisdiction:'fixture'}]};}}}};
 const p=bookingTaxProvider('acct_tenant',{line1:'123 Main',city:'Mesa',state:'AZ',postal_code:'85201',country:'US'},'exclusive',()=>client as never);
 const r=await calculateBookingTax(fixture(),p);assert.equal(r.taxCents,1080);assert.deepEqual(options,{stripeAccount:'acct_tenant'});
 assert.deepEqual((request as {line_items:unknown}).line_items,[{reference:'rental',amount:13500,tax_behavior:'exclusive',tax_code:'txcd_99999999'}]);
});
test('Stripe zero-tax reasons allow legitimate outcomes and reject non-collection',async()=>{
 let reason:string|undefined;
 let topLevelReason:string|undefined=undefined;
 const client={tax:{calculations:{create:async()=>({id:'c',amount_total:10000,tax_amount_exclusive:0,tax_amount_inclusive:0,tax_breakdown:[],expires_at:123}),listLineItems:async function*(){yield {reference:'rental',amount:10000,tax_code:'txcd_99999999',amount_tax:0,taxability_reason:topLevelReason,tax_breakdown:reason?[{taxability_reason:reason}]:[]};}}}};
 const p=bookingTaxProvider('acct_tenant',{line1:'123 Main',city:'Mesa',state:'AZ',postal_code:'85201',country:'US'},'exclusive',()=>client as never);
 await assert.rejects(p([{id:'rental',amountCents:10000,taxable:true,taxCode:'txcd_99999999'}]),/zero booking tax without a supported non-taxable or exemption reason/);
 topLevelReason='not_subject_to_tax';
 await assert.rejects(p([{id:'rental',amountCents:10000,taxable:true,taxCode:'txcd_99999999'}]),/zero booking tax without a supported non-taxable or exemption reason/);
 for(const validReason of ['not_subject_to_tax','customer_exempt','product_exempt','product_exempt_holiday','zero_rated','reverse_charge','portion_product_exempt']){
  reason=validReason;
  const result=await p([{id:'rental',amountCents:10000,taxable:true,taxCode:'txcd_99999999'}]);
  assert.equal(result.lines[0].taxCents,0,validReason);
 }
 for(const invalidReason of ['not_collecting','not_supported','future_unknown_reason','standard_rated','reduced_rated','portion_standard_rated','taxable_basis_reduced','proportionally_rated']){
  reason=invalidReason;
  await assert.rejects(p([{id:'rental',amountCents:10000,taxable:true,taxCode:'txcd_99999999'}]),/zero booking tax without a supported non-taxable or exemption reason/,invalidReason);
 }
});
test('setup checkout zero-tax evidence accepts legitimate zero tax and rejects Stripe not_collecting',async()=>{
 let setupReason='not_subject_to_tax';
 const submitted:Array<Array<{reference:string;amount:number;tax_behavior:string;tax_code?:string}>>=[];
 const client={tax:{calculations:{
  create:async(body:any)=>{submitted.push(body.line_items);return {id:'setup-calc',amount_total:12830,tax_amount_exclusive:830,tax_amount_inclusive:0,tax_breakdown:[],expires_at:123};},
  listLineItems:async function*(){
   yield {reference:'rental',amount:10000,tax_code:'txcd_99999999',amount_tax:830,tax_breakdown:[{taxability_reason:'standard_rated'}]};
   yield {reference:'rental_setup_service:product:rental',amount:2000,tax_code:'txcd_10000000',amount_tax:0,tax_breakdown:[{taxability_reason:setupReason}]};
  },
 }}};
 const input={lines:[{id:'rental',amountCents:10000,taxable:true,taxCode:'txcd_99999999'},{id:'rental_setup_service:product:rental',amountCents:2000,taxable:true,taxCode:'txcd_10000000'}],
  discountCents:0,delivery:{id:'delivery',amountCents:5000,taxable:false},settings:{...settings},exempt:false,depositPercent:50,
  depositExcludedLineIds:new Set(['rental_setup_service:product:rental'])};
 const calculate=()=>calculateBookingTax(input,bookingTaxProvider('acct_test',{line1:'1 Main',city:'Gilbert',state:'AZ',postal_code:'85296',country:'US'},'exclusive',()=>client as never));
 setupReason='not_collecting';
 await assert.rejects(calculate(),/zero booking tax without a supported non-taxable or exemption reason/);
 setupReason='not_subject_to_tax';
 const quote=await calculate();
 assert.deepEqual(submitted.at(-1)?.map(line=>line.reference),['rental','rental_setup_service:product:rental']);
 assert.equal(quote.taxCents,830);
 assert.equal(quote.totalCents,17830);
 assert.equal(quote.depositCents,7500);
 assert.equal(quote.remainingBalanceCents,10330);
 assert.equal(quote.depositCents+quote.remainingBalanceCents,quote.totalCents);
});
test('setup deposit excludes setup and includes delivery once',async()=>{
 const input={...fixture(),lines:[{id:'rental',amountCents:10000,taxable:false},{id:'setup',amountCents:2000,taxable:false}],delivery:{id:'delivery',amountCents:5000,taxable:false},discountCents:0,depositExcludedLineIds:new Set(['setup'])};
 const result=await calculateBookingTax(input,provider);
 assert.equal(result.totalCents,17000);
 assert.equal(result.depositCents,7500);
 assert.equal(result.remainingBalanceCents,9500);
 assert.equal(result.depositCents+result.remainingBalanceCents,result.totalCents);
});
test('checkout persistence/payment wiring uses one final calculation before payment',()=>{
 const route=readFileSync(new URL('../app/api/checkout/route.ts',import.meta.url),'utf8');
 assert.match(route,/tax_cents:taxCents,total_cents:totalCents/);assert.match(route,/unit_amount: depositCents/);
 assert.match(route,/balance_due_cents: totalCents - depositCents/);
 assert.ok(route.indexOf('requiresPriceReview:true')<route.indexOf('supabase.rpc("create_public_booking_quantities_timed"'));
 assert.ok(route.indexOf('if(pricingSnapshotError)')<route.indexOf('stripe.checkout.sessions.create'));
 for(const path of ['book','bookings'])assert.match(readFileSync(new URL(`../app/api/${path}/route.ts`,import.meta.url),'utf8'),/export \{POST\} from "..\/checkout\/route"/);
});
test('migration is additive and prohibits replacing a saved tax snapshot',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/20260928000300_public_booking_tax_snapshots.sql',import.meta.url),'utf8');
 assert.doesNotMatch(sql,/update public\.(bookings|booking_items) set/i);assert.match(sql,/old.tax_snapshot is not null/);assert.match(sql,/from public, anon, authenticated/);
});

test('percentage deposits defer all tax to the remaining balance',async()=>{
 const result=await calculateBookingTax(fixture(),provider);
 assert.equal(result.depositCents,11750);
 assert.equal(result.remainingBalanceCents,12830);
});
test('inclusive prices remove embedded tax from percentage deposits',async()=>{
 const input=fixture();input.settings.calculationMethod='manual';input.settings.displayMode='inclusive';
 const result=await calculateBookingTax(input,provider);
 assert.equal(result.depositCents,Math.round((result.totalCents-result.taxCents)/2));
});
test('full payment still includes tax',async()=>{
 const result=await calculateBookingTax({...fixture(),depositPercent:100},provider);
 assert.equal(result.depositCents,result.totalCents);
 assert.equal(result.remainingBalanceCents,0);
});
test('excluded setup and all tax remain in the balance',async()=>{
 const input=fixture();
 const result=await calculateBookingTax({...input,lines:[...input.lines,{id:'setup',amountCents:2400,taxable:true,taxCode:'txcd_99999999',discountEligible:false}],depositExcludedLineIds:new Set(['setup'])},provider);
 assert.equal(result.depositCents,11750);
 assert.equal(result.remainingBalanceCents,result.totalCents-11750);
});
