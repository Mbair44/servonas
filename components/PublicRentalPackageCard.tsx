"use client";
import {useRef,useState} from "react";
import {publicPackageSavings,type PublicRentalPackage} from "@/lib/publicRentalPackages";
import {storageImageThumbUrl} from "@/lib/storageImageVariants";
import {rentalBundleUsesWeekendPrice} from "@/lib/rentalBundleResolver";

const money=(cents:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
type Availability={available:number;capacity:number;limiting:string[];timezone:string;priceCents:number};

export function PublicRentalPackageCard({pkg,slug,start,end,seasonalOffer,selectedQuantity,onQuantityChange,cartPrice,cartSavings,changing,bookingHref}:{pkg:PublicRentalPackage;slug?:string|null;start:string;end:string;seasonalOffer?:string;selectedQuantity?:number;onQuantityChange?:(quantity:number)=>void|Promise<boolean>;cartPrice?:number;cartSavings?:number;changing?:boolean;bookingHref?:string|null}){
 const [result,setResult]=useState<Availability>();
 const [error,setError]=useState("");
 const [pending,setPending]=useState(false);
 const [confirmation,setConfirmation]=useState("");
 const [confirmationQuantity,setConfirmationQuantity]=useState<number>();
 const busy=useRef(false),requestVersion=useRef(0),requestController=useRef<AbortController|null>(null);
 const datesSelected=Boolean(start&&end);
 const fixedPrice=pkg.weekdayCents===pkg.weekendCents;
 const price=cartPrice??result?.priceCents??(datesSelected?(rentalBundleUsesWeekendPrice(start.slice(0,10))?pkg.weekendCents:pkg.weekdayCents):fixedPrice?pkg.weekdayCents:null);
 const savings=onQuantityChange?cartSavings??0:price===null?0:publicPackageSavings(pkg.individualValueCents,price);
 async function check(){
  if(!slug||!datesSelected||busy.current)return;
  busy.current=true;
  const version=++requestVersion.current;
  requestController.current?.abort();
  const controller=new AbortController();
  requestController.current=controller;
  setPending(true);
  setResult(undefined);
  setError("");
  try{
   const query=new URLSearchParams({id:pkg.id,start,end});if(seasonalOffer)query.set("offer",seasonalOffer);
   const response=await fetch(`/api/public-booking/${encodeURIComponent(slug)}/package-availability?${query}`,{signal:controller.signal});
   const body=await response.json();
   if(!response.ok)throw Error(body.error||"Availability could not be checked.");
   if(version===requestVersion.current)setResult(body);
  }catch(cause){if(version===requestVersion.current&&cause instanceof Error&&cause.name!=="AbortError")setError(cause.message||"Availability could not be checked.");}
  finally{busy.current=false;setPending(false);}
 }
 async function changeQuantity(quantity:number){
  if(!onQuantityChange||changing||pending)return;
  if(!datesSelected&&quantity>(selectedQuantity??0)){setError("Choose an event date before adding this package.");return;}
  setPending(true);setError("");setConfirmation("");
  try{const confirmed=await onQuantityChange(quantity);if(confirmed!==false){setConfirmationQuantity(quantity);setConfirmation(quantity>0?`${pkg.name} quantity updated.`:"Package removed from your booking.");}}
  catch(cause){setError(cause instanceof Error?cause.message:"That package could not be added. Please try again.");}
  finally{setPending(false);}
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
   {onQuantityChange?<div className="package-card-actions">
    <div className={`package-quantity-picker${selectedQuantity?" has-selection":""}`} aria-label={`Quantity for ${pkg.name}`}>
     {!!selectedQuantity&&<><button type="button" aria-label={`Remove one ${pkg.name}`} disabled={pending||changing} onClick={()=>void changeQuantity(selectedQuantity-1)}>−</button><strong aria-live="polite">{selectedQuantity}</strong></>}
     <button type="button" className="package-add-button" disabled={!datesSelected||changing||pending||(selectedQuantity??0)>=10000||(result!==undefined&&(selectedQuantity??0)>=result.available)} onClick={()=>void changeQuantity((selectedQuantity??0)+1)}>{pending?"Adding…":selectedQuantity?"Add one":"Add to cart"}</button>
    </div>
    {!datesSelected&&<small className="package-date-hint">Choose an event date to check availability.</small>}
    {confirmation&&confirmationQuantity===selectedQuantity&&<p className="package-cart-confirmation" role="status" aria-live="polite">✓ {confirmation} <a href="#mixed-cart-title">View booking</a></p>}
   </div>:bookingHref&&<a className="site-secondary-button" href={bookingHref}>Select package</a>}
   {!onQuantityChange&&<a className="site-secondary-button" href="#contact">Ask about this package</a>}
  </div>
 </article>;
}
