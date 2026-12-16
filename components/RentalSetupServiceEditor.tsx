"use client";

import {useActionState,useMemo,useState} from "react";
import type {RentalSetupSaveState} from "@/app/app/[businessSlug]/booking/actions";
import {StripeTaxCodeInput} from "@/components/StripeTaxCodeInput";

type Product={id:string;name:string;category:string|null;image_url?:string|null};
type Props={disabled:boolean;action:(state:RentalSetupSaveState,formData:FormData)=>Promise<RentalSetupSaveState>;settings:any;products:Product[];categories:string[]};
const initial:RentalSetupSaveState={status:"idle"};
const own=(value:Record<string,unknown>,key:string)=>Object.prototype.hasOwnProperty.call(value,key);
const dollars=(cents:unknown)=>((Number(cents)||0)/100).toFixed(2);

export function RentalSetupServiceEditor({disabled,action,settings,products,categories}:Props){
 const [state,formAction,pending]=useActionState(action,initial);
 const [query,setQuery]=useState("");const [category,setCategory]=useState("all");
 const prices=(settings?.prices_by_category??{}) as Record<string,number>;
 const overrides=(settings?.product_overrides??{}) as Record<string,number|null>;
 const visible=useMemo(()=>products.filter(product=>(category==="all"||product.category===category)&&product.name.toLowerCase().includes(query.toLowerCase())),[products,category,query]);
 return <form action={formAction} className="rental-setup-editor">
  <header><div><h2>Optional setup and teardown</h2><p>Charge by physical unit for furniture while leaving inflatables included in their rental service.</p></div><label className="rental-setup-toggle"><input name="setupEnabled" type="checkbox" defaultChecked={Boolean(settings?.enabled)} disabled={disabled}/><span><strong>Service enabled</strong><small>Available only when its existing checkout release gate is enabled.</small></span></label></header>
  <section className="rental-setup-general" aria-label="General setup service settings">
   <label>Service name<input name="setupName" defaultValue={settings?.service_name??"Table & Chair Setup and Teardown"} disabled={disabled}/></label>
   <label>Minimum setup charge<span className="currency-input"><b>$</b><input name="setupMinimum" inputMode="decimal" type="number" min="0" step="0.01" defaultValue={dollars(settings?.minimum_charge_cents)} disabled={disabled}/></span></label>
   <label className="wide">Customer-facing description<textarea name="setupDescription" rows={2} defaultValue={settings?.service_description??""} disabled={disabled}/></label>
   <label className="wide rental-setup-package-toggle"><input name="allowPackageSetup" type="checkbox" defaultChecked={settings?.allow_package_setup!==false} disabled={disabled}/><span><strong>Allow setup and teardown for furniture packages</strong><small>Eligible package components and separately rented furniture use the same per-unit rates and one minimum charge per booking.</small></span></label>
  <label>Setup and teardown tax treatment<select name="setupTaxable" defaultValue={settings?.taxable==null?"inherit":String(settings.taxable)} disabled={disabled}><option value="inherit">Use business default invoice item taxability</option><option value="true">Taxable</option><option value="false">Non-taxable</option></select></label>
  <StripeTaxCodeInput name="setupTaxCode" defaultValue={settings?.tax_code} label="Setup and teardown Stripe Tax code" listId="setup-service-stripe-tax-codes"/>
  <p className="wide">Choose tax treatment and a Stripe classification based on professional tax guidance. Taxable automatic-tax setup requires an explicit service code. It does not inherit the rental equipment code, and a blank code does not mean non-taxable.</p>
  </section>
  <section className="rental-setup-section"><div className="rental-setup-section-title"><div><h3>Category pricing</h3><p>Unchecked categories are ineligible. A $0.00 eligible category is complimentary.</p></div></div>
   <div className="rental-setup-table category-table"><div className="rental-setup-row heading"><span>Category</span><span>Setup eligibility</span><span>Price per physical unit</span></div>{categories.map(name=>{const eligible=own(prices,name);return <div className="rental-setup-row" key={name}><strong>{name}</strong><label className="rental-setup-select"><select name={`setupCategoryMode_${name}`} defaultValue={eligible?"eligible":"ineligible"} disabled={disabled}><option value="eligible">Eligible</option><option value="ineligible">Ineligible</option></select></label><label className="currency-input"><b>$</b><input name={`setupPrice_${name}`} inputMode="decimal" type="number" min="0" step="0.01" defaultValue={eligible?dollars(prices[name]):""} placeholder="0.00" disabled={disabled}/></label></div>})}</div>
  </section>
  <section className="rental-setup-section"><div className="rental-setup-section-title"><div><h3>Product-level overrides</h3><p>Only use overrides when a product differs from its category. All other products inherit automatically.</p></div><div className="rental-setup-filters"><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search products" aria-label="Search products"/><select value={category} onChange={event=>setCategory(event.target.value)} aria-label="Filter products by category"><option value="all">All categories</option>{categories.map(name=><option key={name} value={name}>{name}</option>)}</select></div></div>
   <div className="rental-setup-table product-table"><div className="rental-setup-row heading"><span>Product</span><span>Category</span><span>Pricing behavior</span><span>Custom per-unit price</span><span>Effective setup price</span></div>{visible.map(product=>{const has=own(overrides,product.id),override=overrides[product.id],categoryPrice=product.category&&own(prices,product.category)?prices[product.category]:undefined;const mode=has?(override===null?"ineligible":override===0?"complimentary":"custom"):"inherit";const effective=mode==="ineligible"?"Ineligible":mode==="complimentary"?"Complimentary":mode==="custom"?`$${dollars(override)}`:categoryPrice===undefined?"Ineligible":categoryPrice===0?"Complimentary":`$${dollars(categoryPrice)}`;return <div className="rental-setup-row" key={product.id}><span className="rental-setup-product">{product.image_url?<img src={product.image_url} alt=""/>:<i aria-hidden="true">□</i>}<strong>{product.name}</strong></span><span>{product.category??"Uncategorized"}</span><select name={`setupProductMode_${product.id}`} defaultValue={mode} disabled={disabled}><option value="inherit">Inherit category</option><option value="custom">Custom price</option><option value="complimentary">Complimentary</option><option value="ineligible">Ineligible</option></select><label className="currency-input"><b>$</b><input name={`setupProductPrice_${product.id}`} inputMode="decimal" type="number" min="0" step="0.01" defaultValue={mode==="custom"?dollars(override):""} placeholder="Custom price" disabled={disabled}/></label><strong className={`rental-setup-effective ${effective==="Ineligible"?"ineligible":effective==="Complimentary"?"complimentary":""}`}>{effective}</strong></div>})}</div>{!visible.length&&<p className="rental-setup-empty">No products match these filters.</p>}
  </section>
  <footer><p aria-live="polite" className={state.status==="error"?"error":state.status==="success"?"success":""}>{pending?"Saving setup pricing…":state.message}</p><button className="sv-button" disabled={disabled||pending}>{pending?"Saving…":"Save setup pricing"}</button></footer>
 </form>;
}
