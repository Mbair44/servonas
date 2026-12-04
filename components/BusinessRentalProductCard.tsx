import Link from "next/link";
import type {BusinessSiteRentalItem} from "./BusinessWebsite";
import {RentalPricingFooter} from "./RentalPricingFooter";
import {storageImageThumbUrl} from "@/lib/storageImageVariants";

function dimensionSummary(item:BusinessSiteRentalItem){
 const parts=[
  item.lengthFt?`L ${Number(item.lengthFt).toLocaleString("en-US",{maximumFractionDigits:2})} ft`:null,
  item.widthFt?`W ${Number(item.widthFt).toLocaleString("en-US",{maximumFractionDigits:2})} ft`:null,
  item.heightFt?`H ${Number(item.heightFt).toLocaleString("en-US",{maximumFractionDigits:2})} ft`:null,
 ].filter(Boolean);
 return parts.length?parts.join(" × "):null;
}

export function BusinessRentalProductCard({item,bookingHref,detailsHref}:{item:BusinessSiteRentalItem;bookingHref:string;detailsHref?:string}){
 const dimensions=dimensionSummary(item);
 return <article className="business-site-rental-card">
  <div className="business-site-rental-media">
   {item.imageUrl?<img src={storageImageThumbUrl(item.imageUrl)??item.imageUrl} alt={item.name} loading="lazy"/>:
    <div className="business-site-rental-placeholder" aria-hidden="true">{item.name.slice(0,1)}</div>}
  </div>
  <div className="business-site-rental-content">
   <div className="business-site-rental-copy">
    {item.category&&<span>{item.category}</span>}
    <h3>{detailsHref?<Link href={detailsHref}>{item.name}</Link>:item.name}</h3>
    {dimensions&&<small>{dimensions}</small>}
    {item.description&&<p>{item.description}</p>}
   </div>
   <RentalPricingFooter priceCents={item.dailyPriceCents} rentalHours={item.standardRentalHours}
    multiDayMessage={item.multiDayMessage}
    action={<a href={bookingHref} data-rental-item-id={item.id} aria-label={`Check availability for ${item.name}`}>Check availability</a>}/>
  </div>
 </article>;
}
