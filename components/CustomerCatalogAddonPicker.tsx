"use client";
import {storageImageThumbUrl} from "@/lib/storageImageVariants";
import {publicMoney} from "@/lib/publicBookingNumbers";
import {CheckoutQuantityAction} from "./CheckoutQuantityAction";
import type {CustomerCatalogAddon} from "@/lib/customerCatalogAddonUi";

export function CustomerCatalogAddonPicker({addons,quantities,onChange,notice,loading}:{addons:CustomerCatalogAddon[];quantities:Record<string,number>;onChange:(id:string,quantity:number)=>void;notice?:string;loading?:boolean}){
 if(loading)return <p className="checkout-notice info" role="status">Checking available add-ons…</p>;
 if(!addons.length)return notice?<p className="checkout-notice info" role="status">{notice}</p>:null;
 return <section className="checkout-options" aria-labelledby="customer-addon-title"><h2 id="customer-addon-title">Add-ons <small>Optional</small></h2>{notice&&<p className="checkout-notice info" role="status">{notice}</p>}<div className="rental-upsell-list">{addons.map(addon=>{const quantity=quantities[addon.id]??0;return <article className={`rental-upsell-item checkout-addon-item${quantity?" selected":""}`} key={addon.id}>{addon.imageUrl&&<img src={storageImageThumbUrl(addon.imageUrl)??addon.imageUrl} alt="" loading="lazy"/>}<div><strong>{addon.name}</strong>{addon.description&&<small>{addon.description}</small>}<span>{publicMoney(addon.unitPriceCents)}{addon.maxQuantity>1?" each":""}</span></div><CheckoutQuantityAction name={addon.name} quantity={quantity} max={addon.maxQuantity}
 onChange={value=>onChange(addon.id,value)}/></article>;})}</div></section>;
}
