import test from "node:test";
import assert from "node:assert/strict";
import { previewTaxAwareAmendment } from "../lib/bookingManage/taxAwareAmendment.ts";

const settings={taxEnabled:true,calculationMethod:"automatic" as const,displayMode:"exclusive" as const,manualTaxRateBasisPoints:830,defaultInvoiceItemTaxable:true};
const provider=async(lines:Array<{id:string;amountCents:number}>)=>({calculationId:"calc-amend",lines:lines.map(line=>({id:line.id,taxCents:Math.round(line.amountCents*.083),metadata:{taxability_reason:"standard_rated"}}))});

test("setup and teardown additions calculate only changed lines and exclude them from deposit",async()=>{
 let calls=0;
 const result=await previewTaxAwareAmendment({businessId:"tenant",bookingId:"booking",acceptedVersion:"v1",acceptedTotalCents:20000,acceptedTaxCents:1000,acceptedLines:[{id:"rental",amountCents:19000,taxCents:1000,kind:"rental"}],changes:[{action:"add",kind:"setup",line:{id:"setup",amountCents:2400,taxable:true}},{action:"add",kind:"teardown",line:{id:"teardown",amountCents:800,taxable:true}}],settings,provider:async lines=>{calls++;return provider(lines);},depositPercent:50,amountPaidCents:10000});
 assert.equal(calls,1);
 assert.equal(result.newTotals.taxCents,1265);
 assert.equal(result.newTotals.totalCents,23465);
 assert.equal(result.requiredPaymentCents,0);
 assert.equal(result.newTotals.balanceDueCents,13465);
 assert.equal(result.remainingBalanceCents,13465);
});

test("removing an accepted setup line reverses only its saved amount and tax",async()=>{
 const setup={id:"setup",amountCents:2400,taxCents:199,kind:"setup" as const};
 const result=await previewTaxAwareAmendment({businessId:"tenant",bookingId:"booking",acceptedVersion:"v2",acceptedTotalCents:12998,acceptedTaxCents:999,acceptedLines:[{id:"rental",amountCents:9599,taxCents:800,kind:"rental"},setup],changes:[{action:"remove",line:setup}],settings,provider,depositPercent:50,amountPaidCents:6000});
 assert.equal(result.newTotals.totalCents,10399);
 assert.equal(result.newTotals.taxCents,800);
 assert.equal(result.requiredPaymentCents,0);
});

test("amendment removal must match an accepted component snapshot",async()=>{
 await assert.rejects(previewTaxAwareAmendment({businessId:"tenant",bookingId:"booking",acceptedVersion:"v1",acceptedTotalCents:10000,acceptedTaxCents:800,acceptedLines:[{id:"setup",amountCents:2000,taxCents:166,kind:"setup"}],changes:[{action:"remove",line:{id:"setup",amountCents:1900,taxCents:166,kind:"setup"}}],settings,provider,depositPercent:50,amountPaidCents:0}),/match their accepted snapshot/);
});
