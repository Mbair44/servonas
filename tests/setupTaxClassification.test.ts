import test from "node:test";
import assert from "node:assert/strict";
import {calculateBookingTax} from "../lib/bookingTax.ts";
import {resolveStripeTaxClassification,TaxClassificationConfigurationError} from "../lib/stripeTaxCodes.ts";

const settings={taxEnabled:true,calculationMethod:"automatic" as const,displayMode:"exclusive" as const,manualTaxRateBasisPoints:0,defaultInvoiceItemTaxable:true};
const provider=async(lines:any[])=>({calculationId:"calc",lines:lines.map(line=>({id:line.id,taxCents:line.amountCents?Math.round(line.amountCents*.083):0,metadata:{taxability_reason:"standard_rated"}}))});

test("service classification inherits tenant default and honors explicit taxable and non-taxable settings",()=>{
 assert.deepEqual(resolveStripeTaxClassification({component:"Setup and teardown",taxable:null,defaultTaxable:true,serviceTaxCode:"txcd_10000000",automaticTax:true}),{taxable:true,taxCode:"txcd_10000000",taxCodeSource:"service"});
 assert.equal(resolveStripeTaxClassification({component:"Setup and teardown",taxable:false,defaultTaxable:true,serviceTaxCode:null,automaticTax:true}).taxable,false);
 assert.throws(()=>resolveStripeTaxClassification({component:"Setup and teardown",taxable:true,defaultTaxable:false,serviceTaxCode:null,businessDefaultTaxCode:null,automaticTax:true}),TaxClassificationConfigurationError);
 assert.throws(()=>resolveStripeTaxClassification({component:"Setup and teardown",taxable:true,defaultTaxable:false,serviceTaxCode:null,businessDefaultTaxCode:"txcd_99999999",automaticTax:true,requireServiceCode:true}),TaxClassificationConfigurationError,"rental default must not silently classify setup labor");
 assert.throws(()=>resolveStripeTaxClassification({component:"Setup and teardown",taxable:true,defaultTaxable:false,serviceTaxCode:"not-a-stripe-code",automaticTax:true}),TaxClassificationConfigurationError);
 assert.equal(resolveStripeTaxClassification({component:"Setup and teardown",taxable:true,defaultTaxable:false,serviceTaxCode:"not-a-stripe-code",automaticTax:false}).taxCode,null,"manual mode ignores Stripe code validation");
});

test("production reproduction: $100 rentals, two $12 setup lines, $50 excluded delivery require valid setup code before Stripe",async()=>{
 const lines=[{id:"rental-40",amountCents:4000,taxable:true,taxCode:"txcd_99999999"},{id:"rental-60",amountCents:6000,taxable:true,taxCode:"txcd_99999999"},
  {id:"rental_setup_service:product:table",amountCents:1200,taxable:true,taxCode:null},{id:"rental_setup_service:product:chairs",amountCents:1200,taxable:true,taxCode:null}];
 let calls=0;
 await assert.rejects(calculateBookingTax({lines,discountCents:0,delivery:{id:"delivery",amountCents:5000,taxable:false},settings,exempt:false,depositPercent:50},async()=>{calls++;return provider(lines);}),/rental_setup_service:product:table.*Stripe Tax code/);
 assert.equal(calls,0,"must reject before Stripe call");
 const configured=lines.map((line,index)=>index<2?line:{...line,taxCode:"txcd_10000000"});
 const result=await calculateBookingTax({lines:configured,discountCents:0,delivery:{id:"delivery",amountCents:5000,taxable:false},settings,exempt:false,depositPercent:50},async submitted=>{calls++;assert.deepEqual(submitted.map(line=>line.amountCents),[4000,6000,1200,1200]);assert.ok(submitted.every(line=>line.taxCode));return provider(submitted);});
 assert.equal(result.totalCents,17400+result.taxCents);
 assert.equal(result.depositCents+result.remainingBalanceCents,result.totalCents);
 assert.equal(result.snapshot.lines.find(line=>line.id==="rental_setup_service:product:table")?.taxCode,"txcd_10000000");
});

test("explicitly non-taxable setup is omitted from automatic provider lines without fallback",async()=>{
 const result=await calculateBookingTax({lines:[{id:"rental",amountCents:10000,taxable:true,taxCode:"txcd_99999999"},{id:"setup",amountCents:2400,taxable:false,taxCode:null}],discountCents:0,delivery:{id:"delivery",amountCents:0,taxable:false},settings,exempt:false,depositPercent:50},async submitted=>{assert.deepEqual(submitted.map(line=>line.id),["rental"]);return provider(submitted);});
 assert.equal(result.snapshot.lines.find(line=>line.id==="setup")?.taxCents,0);
});
