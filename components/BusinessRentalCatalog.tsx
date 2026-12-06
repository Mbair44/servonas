"use client";
import {useMemo,useState} from "react";
import type {BusinessSiteRentalItem} from "./BusinessWebsite";
import {RentalPricingFooter} from "./RentalPricingFooter";
import {storageImageThumbUrl} from "@/lib/storageImageVariants";
import type {PublicRentalPackage} from "@/lib/publicRentalPackages";
import {PublicRentalPackageCard} from "./PublicRentalPackageCard";

function dimensionSummary(item:BusinessSiteRentalItem){
 const parts=[
  item.lengthFt?`L ${Number(item.lengthFt).toLocaleString("en-US",{maximumFractionDigits:2})} ft`:null,
  item.widthFt?`W ${Number(item.widthFt).toLocaleString("en-US",{maximumFractionDigits:2})} ft`:null,
  item.heightFt?`H ${Number(item.heightFt).toLocaleString("en-US",{maximumFractionDigits:2})} ft`:null,
 ].filter(Boolean);
 return parts.length?parts.join(" × "):null;
}

export function BusinessRentalCatalog({items,packages=[],bookingSlug,bookingHref,bookingEnabled=true}:{items:BusinessSiteRentalItem[];packages?:PublicRentalPackage[];bookingSlug?:string|null;bookingHref?:string|null;bookingEnabled?:boolean}){
 const [category,setCategory]=useState("All rentals"),[search,setSearch]=useState("");
 const [start,setStart]=useState(""),[end,setEnd]=useState("");
 const categories=useMemo(()=>["All rentals",...Array.from(new Set([...items.map(item=>item.category||"Other rentals"),...packages.map(pkg=>pkg.category||"Rental packages")]))],[items,packages]);
 const visible=useMemo(()=>{const query=search.trim().toLowerCase();return items.filter(item=>(category==="All rentals"||(item.category||"Other rentals")===category)&&(!query||`${item.name} ${item.description??""} ${item.category??""}`.toLowerCase().includes(query)));},[category,items,search]);
 const packageLink=(id:string)=>{
  if(!bookingHref)return null;
  const values=new URLSearchParams();
  if(start&&end){values.set("date",start.slice(0,10));values.set("endDate",end.slice(0,10));values.set("startTime",start.slice(11));values.set("endTime",end.slice(11));}
  return `${bookingHref}${values.size?`${bookingHref.includes("?")?"&":"?"}${values}`:""}#package-${id}`;
 };
 const visiblePackages=packages.filter(pkg=>(category==="All rentals"||(pkg.category||"Rental packages")===category)&&
  [pkg.name,pkg.description,pkg.category,...pkg.components.map(item=>item.name)].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
 return <>
  <div className="business-site-rental-tools">
   <label><span>Search rentals</span><input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Bounce houses, tables, chairs…"/></label>
   <label><span>Category</span><select value={category} onChange={event=>setCategory(event.target.value)}>{categories.map(value=><option value={value} key={value}>{value}</option>)}</select></label>
  </div>
  {visiblePackages.length>0&&bookingSlug&&<fieldset className="business-site-rental-tools">
   <legend>Check package availability in the rental business’s local time</legend>
   <label><span>Rental start (local time)</span><input type="datetime-local" value={start} onChange={event=>setStart(event.target.value)}/></label>
   <label><span>Rental end (local time)</span><input type="datetime-local" value={end} min={start||undefined} onChange={event=>setEnd(event.target.value)}/></label>
  </fieldset>}
 {visible.length||visiblePackages.length?<div className="business-site-rental-grid">{visible.map(item=>{const dimensions=dimensionSummary(item);return <article className="business-site-rental-card" key={item.id}>
   <div className="business-site-rental-media">{item.imageUrl?<img src={storageImageThumbUrl(item.imageUrl)??item.imageUrl} alt={item.name} loading="lazy"/>:<div className="business-site-rental-placeholder" aria-hidden="true">{item.name.slice(0,1)}</div>}</div>
   <div className="business-site-rental-content">
    <div className="business-site-rental-copy">{item.category&&<span>{item.category}</span>}<h3>{item.name}</h3>{dimensions&&<small>{dimensions}</small>}{item.description&&<p>{item.description}</p>}</div>
    <RentalPricingFooter priceCents={item.dailyPriceCents} rentalHours={item.standardRentalHours} multiDayMessage={item.multiDayMessage} action={bookingEnabled?<a href="#book-online" data-rental-item-id={item.id} aria-label={`Check availability for ${item.name}`}>Check availability</a>:<a href="#contact">Ask about this rental</a>}/>
   </div>
  </article>})}{visiblePackages.map(pkg=><PublicRentalPackageCard key={JSON.stringify([pkg.id,start,end])} pkg={pkg} slug={bookingSlug} bookingHref={packageLink(pkg.id)} start={start} end={end}/>)}</div>:<div className="business-site-rental-empty"><strong>No rentals match those filters.</strong><p>Choose another category or clear your search.</p></div>}
 </>;
}
