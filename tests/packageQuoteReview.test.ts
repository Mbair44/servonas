import test from "node:test";
import assert from "node:assert/strict";
import {packageQuoteAmountsReady} from "../lib/packageQuoteReview.ts";

test("a valid package estimate enables read-only final quote acquisition without a deposit",()=>{
 assert.equal(packageQuoteAmountsReady({requestAuthoritativeQuote:true,previewAvailable:true,totalCents:9000,depositCents:Number.NaN}),true);
 assert.equal(packageQuoteAmountsReady({requestAuthoritativeQuote:true,previewAvailable:false,totalCents:9000,depositCents:Number.NaN}),false);
 assert.equal(packageQuoteAmountsReady({requestAuthoritativeQuote:true,previewAvailable:true,totalCents:Number.NaN,depositCents:Number.NaN}),false);
});

test("booking submission requires an authoritative deposit after quote acquisition",()=>{
 assert.equal(packageQuoteAmountsReady({requestAuthoritativeQuote:false,previewAvailable:true,totalCents:9000,depositCents:4500}),true);
 assert.equal(packageQuoteAmountsReady({requestAuthoritativeQuote:false,previewAvailable:true,totalCents:9000,depositCents:Number.NaN}),false);
});
