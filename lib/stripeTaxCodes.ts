export type StripeTaxCodeSource="item"|"category"|"service"|"addon_default"|"service_default"|"delivery_default"|"business"|null;
export type StripeTaxCodeOption={id:string;name:string;description:string};

// This is only the offline/loading fallback. The picker loads Stripe's complete
// Tax Code catalog from the authenticated server route.
export const stripeTaxCodeFallbackOptions:StripeTaxCodeOption[]=[
 {id:"txcd_99999999",name:"General — Tangible Goods",description:"Physical goods; use as the normal starting classification for rental equipment when your tax professional has not provided a more specific Stripe code."},
 {id:"txcd_10000000",name:"General — Services",description:"General services. Do not use for physical rental equipment unless it is the appropriate classification for your business."},
];

export function filterStripeTaxCodeOptions(options:StripeTaxCodeOption[],query:string,limit=25){
 const normalized=query.trim().toLocaleLowerCase();
 return options.filter(option=>!normalized||[option.id,option.name,option.description].some(value=>value.toLocaleLowerCase().includes(normalized))).slice(0,limit);
}

export function validStripeTaxCode(value:string|null|undefined){return value==null||value===""||/^txcd_[A-Za-z0-9_]+$/.test(value);}

export type StripeTaxClassification={taxable:boolean;taxCode:string|null;taxCodeSource:StripeTaxCodeSource};
export class TaxClassificationConfigurationError extends Error{
 readonly code="TAX_CLASSIFICATION_REQUIRED";
 constructor(readonly component:string,readonly instruction:string){super(`${component} is configured as taxable, but its Stripe Tax classification is missing or invalid. ${instruction}`);this.name="TaxClassificationConfigurationError";}
}
export function resolveStripeTaxClassification(input:{component:string;taxable?:boolean|null;defaultTaxable:boolean;itemTaxCode?:string|null;categoryTaxCode?:string|null;serviceTaxCode?:string|null;addonDefaultTaxCode?:string|null;serviceDefaultTaxCode?:string|null;deliveryDefaultTaxCode?:string|null;businessDefaultTaxCode?:string|null;automaticTax:boolean;requireServiceCode?:boolean}) : StripeTaxClassification{
 const taxable=input.taxable??input.defaultTaxable;
 const candidates:[StripeTaxCodeSource,string|null|undefined][]=[["item",input.itemTaxCode],["category",input.categoryTaxCode],["service",input.serviceTaxCode],["addon_default",input.addonDefaultTaxCode],["service_default",input.serviceDefaultTaxCode],["delivery_default",input.deliveryDefaultTaxCode],["business",input.businessDefaultTaxCode]];
 let resolved:{taxCode:string|null;source:StripeTaxCodeSource}={taxCode:null,source:null};
 for(const [source,value] of candidates){const normalized=value?.trim()||null;if(normalized){resolved={taxCode:normalized,source};break;}}
 if(resolved.taxCode&&!validStripeTaxCode(resolved.taxCode)){
  if(input.automaticTax&&taxable)throw new TaxClassificationConfigurationError(input.component,"Choose a valid Stripe Tax code from the classification picker.");
  resolved={taxCode:null,source:null};
 }
 if(input.automaticTax&&taxable&&(!resolved.taxCode||(input.requireServiceCode&&resolved.source!=="service"&&resolved.source!=="service_default")))throw new TaxClassificationConfigurationError(input.component,"Choose this component’s Stripe Tax classification in tax settings, then retry.");
 return {taxable,taxCode:resolved.taxCode,taxCodeSource:resolved.source};
}
export function resolveRentalStripeTaxCode(input:{itemTaxCode?:string|null;categoryTaxCode?:string|null;businessDefaultTaxCode?:string|null}){
 const resolved=resolveStripeTaxClassification({component:"Rental",taxable:true,defaultTaxable:true,...input,automaticTax:false});
 return {taxCode:resolved.taxCode,source:resolved.taxCodeSource};
}

export function resolveCatalogAddonTaxClassification(input:{name:string;taxable:boolean;taxCode?:string|null;defaultAddonTaxCode?:string|null;automaticTax:boolean}){
 return resolveStripeTaxClassification({component:input.name,taxable:input.taxable,defaultTaxable:false,itemTaxCode:input.taxCode,addonDefaultTaxCode:input.defaultAddonTaxCode,automaticTax:input.automaticTax});
}
