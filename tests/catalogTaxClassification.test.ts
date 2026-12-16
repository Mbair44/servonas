import test from "node:test";
import assert from "node:assert/strict";
import {resolveCatalogAddonTaxClassification,TaxClassificationConfigurationError} from "../lib/stripeTaxCodes.ts";

const rental="txcd_99999999";
const service="txcd_10000000";

test("catalog classification uses an explicit item override ahead of its tenant default",()=>{
  assert.deepEqual(resolveCatalogAddonTaxClassification({name:"Banner",taxable:true,taxCode:service,defaultAddonTaxCode:rental,automaticTax:true}),{taxable:true,taxCode:service,taxCodeSource:"item"});
});

test("catalog classification inherits its tenant add-on default when an item has no override",()=>{
  assert.deepEqual(resolveCatalogAddonTaxClassification({name:"Generator",taxable:true,taxCode:null,defaultAddonTaxCode:rental,automaticTax:true}),{taxable:true,taxCode:rental,taxCodeSource:"addon_default"});
});

test("explicitly non-taxable accessories do not inherit a taxable tenant default",()=>{
  assert.deepEqual(resolveCatalogAddonTaxClassification({name:"Non-taxable accessory",taxable:false,taxCode:null,defaultAddonTaxCode:rental,automaticTax:true}),{taxable:false,taxCode:rental,taxCodeSource:"addon_default"});
});

test("taxable accessories fail before provider use when neither item nor tenant has a classification",()=>{
  assert.throws(()=>resolveCatalogAddonTaxClassification({name:"Standalone generator",taxable:true,taxCode:null,defaultAddonTaxCode:null,automaticTax:true}),TaxClassificationConfigurationError);
});

test("manual mode preserves configured taxable behavior without requiring Stripe codes",()=>{
  assert.deepEqual(resolveCatalogAddonTaxClassification({name:"Manual banner",taxable:true,taxCode:null,defaultAddonTaxCode:null,automaticTax:false}),{taxable:true,taxCode:null,taxCodeSource:null});
});
