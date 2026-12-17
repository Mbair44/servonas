"use client";
import {useRef,useState} from "react";
import {publicPackageSavings,type PublicRentalPackage} from "@/lib/publicRentalPackages";
import {storageImageThumbUrl} from "@/lib/storageImageVariants";
import {rentalBundleUsesWeekendPrice} from "@/lib/rentalBundleResolver";

const money=(cents:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
type Availability={available:number;timezone:string;priceCents:number};

export function PublicRentalPackageCard({pkg,slug,start,end,selectedQuantity,onQuantityChange,cartPrice,cartSavings,changing,bookingHref}:{pkg:PublicRentalPackage;slug?:string|null;start:string;end:string;selectedQuantity?:number;onQuantityChange?:(quantity:number)=>void;cartPrice?:number;cartSavings?:number;changing?:boolean;bookingHref?:string|null}){
 const [result,setResult]=useState<Availability>();
 const [error,setError]=useState("");
 const [pending,setPending]=useState(false);
 const busy=useRef(false);
 const datesSelected=Boolean(start&&end);
 const fixedPrice=pkg.weekdayCents===pkg.weekendCents;
 const price=cartPrice??result?.priceCents??(datesSelected?(rentalBundleUsesWeekendPrice(start.slice(0,10))?pkg.weekendCents:pkg.weekdayCents):fixedPrice?pkg.weekdayCents:null);
 const savings=onQuantityChange?cartSavings??0:price===null?0:publicPackageSavings(pkg.individualValueCents,price);
 async function check(){
  if(!slug||!datesSelected||busy.current)return;
  busy.current=true;
  setPending(true);
  setResult(undefined);
  setError("");
  try{
   const query=new URLSearchParams({id:pkg.id,start,end});
   const response=await fetch(`/api/public-booking/${encodeURIComponent(slug)}/package-availability?${query}`);
   const body=await response.json();
   if(!response.ok)throw Error(body.error||"Availability could not be checked.");
   setResult(body);
  }catch(cause){setError(cause instanceof Error?cause.message:"Availability could not be checked.");}
  finally{busy.current=false;setPending(false);}
 }
 return <article id={onQuantityChange?`package-${pkg.id}`:undefined} className="business-site-rental-card">
  <div className="business-site-rental-media">{pkg.imageUrl?<img src={storageImageThumbUrl(pkg.imageUrl)??pkg.imageUrl} alt={pkg.name} loading="lazy"/>:<div className="business-site-rental-placeholder" aria-hidden="true">{pkg.name.slice(0,1)}</div>}</div>
  <div className="business-site-rental-content">
   <div className="business-site-rental-copy">
    <span>{pkg.category??"Rental packages"}</span><h3>{pkg.name}</h3>
    {pkg.description&&<p>{pkg.description}</p>}
    <ul aria-label="Included equipment">{pkg.components.map((component,index)=><li key={index}>{component.quantity} × {component.name}</li>)}</ul>
   </div>
   <div className="business-site-package-price">
    <strong>{price===null?`${money(pkg.weekdayCents)} Mon–Thu · ${money(pkg.weekendCents)} Fri–Sun`:money(price)} <span>per package</span></strong>
    <small>{cartPrice!==undefined?(savings>0?`Save ${money(savings)} per package for these dates`:""):`${money(pkg.individualValueCents)} at standard individual rental rates${savings>0?` · Save ${money(savings)}`:""}`}</small>
   </div>
   {slug&&datesSelected&&<button type="button" className="site-secondary-button" disabled={pending} onClick={()=>void check()}>{pending?"Checking…":"Check package availability"}</button>}
   {error&&<p role="alert">{error}</p>}
   {result&&<p role="status">{result.available>0?`${result.available} available at time of check`:"Unavailable for the selected period"} · {result.timezone}</p>}
   {onQuantityChange?<div className="quantity-picker" aria-label={`Quantity for ${pkg.name}`}>
    {!!selectedQuantity&&<><button type="button" aria-label={`Remove one ${pkg.name}`} onClick={()=>onQuantityChange(selectedQuantity-1)}>−</button><strong>{selectedQuantity}</strong></>}
    <button type="button" disabled={!datesSelected||changing||(selectedQuantity??0)>=10000} onClick={()=>onQuantityChange((selectedQuantity??0)+1)}>{selectedQuantity?`Add one ${pkg.name}`:"Add package to cart"}</button>
   </div>:bookingHref&&<a className="site-secondary-button" href={bookingHref}>Select package</a>}
   {!onQuantityChange&&<a className="site-secondary-button" href="#contact">Ask about this package</a>}
  </div>
 </article>;
}
