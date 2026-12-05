import Link from "next/link";
import type {CSSProperties} from "react";
import {BusinessRentalProductCard} from "./BusinessRentalProductCard";
import type {BusinessSiteData} from "./BusinessWebsite";
import {PublicRentalPackageCard} from "./PublicRentalPackageCard";
import {publicRentalSlug} from "@/lib/publicRental";
import type {PublicRentalPackage} from "@/lib/publicRentalPackages";

type CategoryPage={
 slug:string;
 title:string;
 intro?:string|null;
 hero_image_url?:string|null;
 delivery_info?:string|null;
 faqs?:{question:string;answer:string}[]|null;
};

export function CategoryLanding({page,site,itemIds,packages=[],bookingUrl,websiteUrl,locationPages=[]}:{
 page:CategoryPage;
 site:BusinessSiteData;
 itemIds:string[];
 packages?:PublicRentalPackage[];
 bookingUrl:string;
 websiteUrl:string;
 locationPages?:{slug:string;city:string}[];
}){
 const prefix=websiteUrl.replace(/\/$/,"");
 const selectedIds=new Set(itemIds);
 const items=site.rentalItems.filter(item=>selectedIds.has(item.id));
 const theme={"--site-primary":site.primaryColor,"--site-secondary":site.secondaryColor} as CSSProperties;
 return <main className={`business-site template-${site.template} business-site-category`} style={theme}>
  <header className="business-site-header">
   <Link href={websiteUrl} className="business-site-brand">
    {site.logoUrl?<img src={site.logoUrl} alt=""/>:<i aria-hidden="true">{site.name.slice(0,1)}</i>}
    <strong>{site.name}</strong>
   </Link>
   <nav aria-label="Main navigation">
    <Link href={`${prefix}/#rentals`}>Rentals</Link>
    <Link href={`${prefix}/#about`}>About</Link>
    <Link href={`${prefix}/#areas`}>Service Areas</Link>
    <Link href={`${prefix}/#contact`}>Contact</Link>
   </nav>
   <div><a className="site-primary-button" href="#available">Check Availability</a></div>
  </header>
  <div className="business-site-category-intro">
   <h1>{page.title}</h1>
   {page.intro&&<p>{page.intro}</p>}
   {page.hero_image_url&&<img src={page.hero_image_url} alt=""/>}
  </div>
  {Boolean(site.categoryPages?.length)&&<nav className="business-site-category-section" aria-label="Rental categories">
   <div className="business-site-area-list">
    {site.categoryPages?.map(category=><Link key={category.slug} href={`${prefix}/${category.slug}`}
     aria-current={category.slug===page.slug?"page":undefined}>{category.title}</Link>)}
   </div>
  </nav>}
  <section className="business-site-category-section" id="available">
   <h2>Available rentals</h2>
   <div className="business-site-rental-grid">
    {items.map(item=><BusinessRentalProductCard key={item.id} item={item}
     detailsHref={`${prefix}/rentals/${publicRentalSlug(item)}`} bookingHref={`${bookingUrl}?item=${item.id}`}/>)}
    {packages.map(pkg=><PublicRentalPackageCard key={pkg.id} pkg={pkg} start="" end="" bookingHref={`${bookingUrl}?package=${pkg.id}`}/>)}
   </div>
   {page.delivery_info&&<p>{page.delivery_info}</p>}
  </section>
  {Boolean(page.faqs?.length)&&<section className="business-site-category-section">
   <h2>Questions</h2>
   {page.faqs?.map(faq=><details key={faq.question}><summary>{faq.question}</summary><p>{faq.answer}</p></details>)}
  </section>}
  {locationPages.length>0&&<nav className="business-site-category-section" aria-label="Browse rentals by city">
   <h2>Browse rentals by city</h2>
   <div className="business-site-area-list">
    {locationPages.map(location=><Link key={location.slug} href={`${prefix}/${location.slug}`}>{location.city}</Link>)}
   </div>
  </nav>}
 </main>;
}
