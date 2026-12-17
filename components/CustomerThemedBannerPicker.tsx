"use client";
import {publicMoney} from "@/lib/publicBookingNumbers";
import {storageImageThumbUrl} from "@/lib/storageImageVariants";

export type CustomerThemedBanner={id:string;name:string;description:string|null;imageUrl:string|null;unitPriceCents:number;inventoryItemId:string};

export function CustomerThemedBannerPicker({rentals,banners,selections,loading,notice,onChange}:{rentals:{id:string;name:string}[];banners:CustomerThemedBanner[];selections:Record<string,string>;loading?:boolean;notice?:string;onChange:(inventoryItemId:string,bannerId:string|null)=>void}){
 if(!loading&&!banners.length)return null;
 return <section className="checkout-options" aria-labelledby="themed-banner-title">
  <h2 id="themed-banner-title">Themed banners <small>Optional</small></h2>
  {loading?<p role="status" className="checkout-notice info">Checking available banners…</p>:rentals.map(rental=>{
   const choices=banners.filter(banner=>banner.inventoryItemId===rental.id);
   if(!choices.length)return null;
   return <fieldset className="checkout-banner-group" key={rental.id}><legend>{rental.name}</legend>
    <div className="checkout-banner-choices">
     <label className={`checkout-banner-choice${!selections[rental.id]?" selected":""}`}>
      <input type="radio" name={`banner-${rental.id}`} checked={!selections[rental.id]} onChange={()=>onChange(rental.id,null)}/>
      <span><strong>No thanks</strong><small>Keep this inflatable as-is.</small></span>
     </label>
     {choices.map(banner=><label className={`checkout-banner-choice${selections[rental.id]===banner.id?" selected":""}`} key={banner.id}>
      <input type="radio" name={`banner-${rental.id}`} checked={selections[rental.id]===banner.id} onChange={()=>onChange(rental.id,banner.id)}/>
      {banner.imageUrl&&<img src={storageImageThumbUrl(banner.imageUrl)??banner.imageUrl} alt="" loading="lazy"/>}
      <span><strong>{banner.name}</strong>{banner.description&&<small>{banner.description}</small>}<b>{publicMoney(banner.unitPriceCents)}</b></span>
     </label>)}
    </div>
   </fieldset>;
  })}
  {notice&&<p className="checkout-notice info" role="status">{notice}</p>}
 </section>;
}
