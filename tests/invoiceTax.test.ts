import test from "node:test";
import assert from "node:assert/strict";
import { calculateInvoiceDocumentWithTax, resolveInvoiceTaxContext } from "../lib/financial/tax.ts";
import { assertCompleteStripeTaxLineResults, calculateStripeTaxForInvoice, type StripeTaxLineResult } from "../lib/financial/stripeTax.ts";

const settings = {
  taxEnabled: true,
  calculationMethod: "manual" as const,
  manualTaxRateBasisPoints: 830,
  displayMode: "exclusive" as const,
  defaultInvoiceItemTaxable: true,
};

test("tax disabled leaves invoice totals unchanged", () => {
  const result = calculateInvoiceDocumentWithTax({
    currency: "USD",
    taxContext: resolveInvoiceTaxContext({ settings: { ...settings, taxEnabled: false }, customer: null }),
    lines: [{ currency: "USD", quantity: "1", unitPriceCents: 15_000, taxable: true }],
  });
  assert.equal(result.taxTotalCents, 0);
  assert.equal(result.grandTotalCents, 15_000);
  assert.equal(result.taxSnapshot.taxSource, "tax_disabled");
});

test("strict invoice tax reconciliation rejects provider zero-tax non-collection",()=>{
  const result={taxCents:0,taxRateBasisPoints:0,taxProviderMetadata:{tax_breakdown:[{taxability_reason:"not_collecting"}]},externalTaxCalculationId:"taxcalc_test"};
  assert.throws(()=>assertCompleteStripeTaxLineResults({references:["rental"],results:new Map([["rental",result]]),expectedTaxCents:0}),/zero invoice tax without a supported non-taxable or exemption reason/);
  const valid={...result,taxProviderMetadata:{tax_breakdown:[{taxability_reason:"zero_rated"}]}};
  assert.doesNotThrow(()=>assertCompleteStripeTaxLineResults({references:["rental"],results:new Map([["rental",valid]]),expectedTaxCents:0}));
  assert.throws(()=>assertCompleteStripeTaxLineResults({references:["rental"],results:new Map([["rental",valid],["extra",valid]]),expectedTaxCents:0}),/incomplete tax line results/);
});

test("automatic invoice tax reads connected-account line items and rejects not-collecting setup tax",async()=>{
  let setupReason="not_subject_to_tax";
  let listingAccount:string|undefined;
  const input={stripeAccountId:"acct_tenant",address:{line1:"123 Main",line2:null,city:"Gilbert",state:"AZ",postalCode:"85296",country:"US",source:"job_service_location" as const,snapshot:{source:"job_service_location" as const,line1:"123 Main",line2:null,city:"Gilbert",state:"AZ",postalCode:"85296",country:"US"}},customer:null,settings:{...settings,calculationMethod:"automatic" as const},currency:"USD",lines:[{id:"rental",name:"Rental",quantity:"1",unitPriceCents:10000,taxable:true,taxCode:"txcd_99999999"},{id:"setup",name:"Setup",quantity:"1",unitPriceCents:2000,taxable:true,taxCode:"txcd_10000000"}]};
  const client={tax:{calculations:{
    create:async()=>({id:"invoice-calc",tax_amount_exclusive:830,tax_amount_inclusive:0,amount_total:12830,tax_breakdown:[]}),
    listLineItems:async function*(...args:any[]){listingAccount=args[2]?.stripeAccount;yield {reference:"rental",amount:10000,amount_tax:830,tax_breakdown:[{taxability_reason:"standard_rated"}]};yield {reference:"setup",amount:2000,amount_tax:0,tax_breakdown:[{taxability_reason:setupReason}]};},
  }}};
  const calculate=()=>calculateStripeTaxForInvoice(input,()=>client as never);
  const accepted=await calculate();
  assert.equal(listingAccount,"acct_tenant");
  assert.equal(accepted.totals.taxTotalCents,830);
  assert.equal(accepted.lineResults[1].taxCents,0);
  setupReason="not_collecting";
  await assert.rejects(calculate(),(error:unknown)=>error instanceof Error&&error.name==="InvoiceAutomaticTaxError"&&/zero invoice tax/.test(error.message));
});

test("manual tax applies only to taxable items", () => {
  const result = calculateInvoiceDocumentWithTax({
    currency: "USD",
    taxContext: resolveInvoiceTaxContext({ settings, customer: null }),
    lines: [
      { currency: "USD", quantity: "1", unitPriceCents: 15_000, taxable: true },
      { currency: "USD", quantity: "1", unitPriceCents: 5_000, taxable: false },
    ],
  });
  assert.equal(result.taxSnapshot.taxableSubtotalCents, 15_000);
  assert.equal(result.taxTotalCents, 1_245);
  assert.equal(result.grandTotalCents, 21_245);
});

test("tax-exempt customer overrides taxable lines", () => {
  const result = calculateInvoiceDocumentWithTax({
    currency: "USD",
    taxContext: resolveInvoiceTaxContext({
      settings,
      customer: { id: "cust_1", taxExempt: true, taxExemptionReference: "CERT-42" },
    }),
    lines: [{ currency: "USD", quantity: "1", unitPriceCents: 15_000, taxable: true }],
  });
  assert.equal(result.taxTotalCents, 0);
  assert.equal(result.taxSnapshot.taxExemptCustomer, true);
  assert.equal(result.taxSnapshot.taxExemptionReference, "CERT-42");
  assert.equal(result.taxSnapshot.taxSource, "customer_exempt");
});

test("manual tax rounds in cents and snapshots the rate", () => {
  const result = calculateInvoiceDocumentWithTax({
    currency: "USD",
    taxContext: resolveInvoiceTaxContext({
      settings: { ...settings, manualTaxRateBasisPoints: 1000 },
      customer: null,
    }),
    lines: [{ currency: "USD", quantity: "1", unitPriceCents: 5, taxable: true }],
  });
  assert.equal(result.taxTotalCents, 1);
  assert.equal(result.taxSnapshot.taxRateBasisPoints, 1000);
});

test("invoice tax calculations are deterministic for snapshot stability", () => {
  const taxCalculatedAt = "2035-01-02T03:04:05.000Z";
  const input = {
    currency: "USD",
    taxContext: resolveInvoiceTaxContext({ settings, customer: null }),
    lines: [{ currency: "USD", quantity: "3.125", unitPriceCents: 725, taxable: true }],
    feesCents: [99],
    taxCalculatedAt,
  };
  assert.deepEqual(calculateInvoiceDocumentWithTax(input), calculateInvoiceDocumentWithTax(input));
});
