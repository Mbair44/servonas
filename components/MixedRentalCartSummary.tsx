"use client";
import type {PublicRentalPackage} from "@/lib/publicRentalPackages";
import type {MixedRentalCartPreview,RentalSelection} from "@/lib/mixedRentalCart";
import {publicMoney as money} from "@/lib/publicBookingNumbers";
import {storageImageThumbUrl} from "@/lib/storageImageVariants";

export function MixedRentalCartSummary({selections,packages,quote,error,loading,changing,onQuantity,names,setupFeeCents=0,bannerEstimateCents=0}:{
 selections:RentalSelection[];packages:PublicRentalPackage[];quote?:MixedRentalCartPreview;error:string;loading:boolean;changing:boolean;
 onQuantity:(line:RentalSelection,quantity:number)=>void;names:Record<string,string>;setupFeeCents?:number;bannerEstimateCents?:number
}){
 return <section className="selected-summary" aria-label="Mixed rental cart">
  {selections.map(line=>{
   const pkg=line.kind==="package"?packages.find(item=>item.id===line.id):undefined;
   const priced=quote?.lines.find(item=>item.kind===line.kind&&item.id===line.id);
   const name=priced?.name??pkg?.name??names[line.id]??(line.kind==="package"?"Unavailable package":"Unavailable selection");
   return <article className="rental-summary-item" key={`${line.kind}:${line.id}`}>
    <div className="summary-line">
     <span>{line.kind==="package"&&(pkg?.imageUrl?<img alt="" width={54} height={42} src={storageImageThumbUrl(pkg.imageUrl)??pkg.imageUrl} style={{objectFit:"cover",marginInlineEnd:8}}/>:<small>Package · </small>)}{name} × {line.quantity}</span>
     <strong>{priced?money(priced.subtotalCents):"Price pending"}</strong>
    </div>
    {priced&&<small>{money(priced.unitPriceCents)} each{priced.savingsCents?` · Save ${money(priced.savingsCents)} per package`:""}</small>}
    {pkg&&<details><summary>Included equipment</summary><ul>{pkg.components.map(item=><li key={item.name}>{item.quantity*line.quantity} × {item.name}</li>)}</ul></details>}
    {line.kind==="package"&&<div className="inline-actions">
     <button type="button" aria-label={`Remove one ${name}`} onClick={()=>onQuantity(line,line.quantity-1)}>−</button>
     <button type="button" disabled={changing||!pkg||line.quantity>=10000} aria-label={`Add one ${name}`} onClick={()=>onQuantity(line,line.quantity+1)}>+</button>
    </div>}
    <button type="button" className="text-button" onClick={()=>onQuantity(line,0)}>Remove {name}</button>
   </article>;
  })}
  {loading&&<p role="status">Checking cart prices and availability…</p>}
  {error&&<p role="alert">{error}</p>}
  {quote?.issues.map((issue,index)=><p key={index} role="alert">{issue}</p>)}
  {quote?.promoError&&<p role="status">{quote.promoError}</p>}
  {quote?.available&&<div aria-live="polite">
   <div className="summary-line"><span>Packages and rentals</span><strong>{money(quote.rentalSubtotalCents)}</strong></div>
   {!!quote.addonSubtotalCents&&<div className="summary-line"><span>Add-ons</span><strong>{money(quote.addonSubtotalCents)}</strong></div>}
   {!!quote.discountCents&&<div className="summary-line"><span>Estimated discount</span><strong>−{money(quote.discountCents)}</strong></div>}
   {!!bannerEstimateCents&&<div className="summary-line"><span>Selected banners</span><strong>{money(bannerEstimateCents)}</strong></div>}
   {!!setupFeeCents&&<div className="summary-line"><span>Setup and teardown estimate</span><strong>{money(setupFeeCents)}</strong></div>}
   <div className="summary-total"><span>Estimated cart total before fees and taxes</span><strong>{money(quote.totalCents+setupFeeCents+bannerEstimateCents)}</strong></div>
   <small>{setupFeeCents>0?"Includes the selected setup estimate. ":""}Final tax, delivery, deposit, and remaining balance are confirmed in the authoritative price review. Prices and availability are checked for the current dates; this cart does not hold equipment.</small>
  </div>}
 </section>;
}
