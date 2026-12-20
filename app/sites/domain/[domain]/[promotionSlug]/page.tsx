import {publicVisualPage,visualMetadata,verifiedVisualDomain} from "@/lib/website-builder/public-server";
import {PublicVisualWebsite} from "@/components/PublicVisualWebsite";
import {loadPromotionEligibility,filterPromotionInventory} from "@/lib/promotionEligibility";
import {notFound} from "next/navigation";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {loadPublishedBusinessWebsiteByDomain,resolveVerifiedWebsiteDomain} from "@/lib/businessWebsite";
import {PromotionLanding} from "@/components/PromotionLanding";
import {CategoryLanding} from "@/components/CategoryLanding";
import {TenantMetaPixel} from "@/components/TenantMetaPixel";
import {TenantBookingFunnelTracker} from "@/components/TenantBookingFunnelTracker";
import {LocationLanding} from "@/components/LocationLanding";
import {MarketingPageLanding} from "@/components/MarketingPageLanding";
import type {Metadata} from "next";
import {tenantMetadata} from "@/lib/publicTenantSeo";
import {TenantLandingSchema} from "@/components/TenantPublicSchema";
import {categoryPageIsIndexable,indexableCategoryPages} from "@/lib/publicCategoryPages";
import {publicLandingItems} from "@/lib/rentalLandingPages";
import {loadPublicRentalPackages} from "@/lib/publicRentalPackages";
import {categoryLandingPackages} from "@/lib/categoryLandingPackages";
import {ThanksgivingLanding} from "@/components/ThanksgivingLanding";
import {ChristmasLanding} from "@/components/ChristmasLanding";
import {COPPER_STATE_BOUNCE_BUSINESS_ID} from "@/lib/thanksgivingRentalOffer";

export const dynamic="force-dynamic";

export async function generateMetadata({params}:{params:Promise<{domain:string;promotionSlug:string}>}):Promise<Metadata>{
 const {domain,promotionSlug}=await params,db=getSupabaseAdmin();if(!db)return{};
 const early=await verifiedVisualDomain(domain,promotionSlug);
 if(early)return visualMetadata(early.result,early.settings,`https://${domain}`);
 const website=await resolveVerifiedWebsiteDomain(db,domain);if(!website)return{};
 const visual=await publicVisualPage(website.business_id,promotionSlug,"");
 if(visual)return visualMetadata(visual,website,`https://${domain}`);

 if(promotionSlug==="thanksgiving"&&website.business_id===COPPER_STATE_BOUNCE_BUSINESS_ID)return tenantMetadata({settings:website,fallbackBase:`https://${domain}`,path:"/thanksgiving",title:"Thanksgiving Inflatable Rentals | Copper State Bounce",description:"Get your Copper State Bounce inflatable Wednesday and enjoy it through Friday for the one-day rental price."});
 if(promotionSlug==="christmas"&&website.business_id===COPPER_STATE_BOUNCE_BUSINESS_ID)return tenantMetadata({settings:website,fallbackBase:`https://${domain}`,path:"/christmas",title:"Christmas Inflatable Rentals | Copper State Bounce",description:"Get your Copper State Bounce inflatable for Christmas with Wednesday, December 23 delivery, Saturday pickup, and the price of one day."});
 const [location,category,promotion]=await Promise.all([db.from("business_location_pages").select("page_title,meta_description,og_title,og_description,slug").eq("business_id",website.business_id).ilike("slug",promotionSlug).eq("status","published").maybeSingle(),db.from("category_website_pages").select("category_id,title,intro,seo_title,meta_description,slug").eq("business_id",website.business_id).ilike("slug",promotionSlug).eq("status","published").maybeSingle(),db.from("promotions").select("headline,subheadline,slug").eq("business_id",website.business_id).ilike("slug",promotionSlug).eq("status","active").eq("landing_page_enabled",true).maybeSingle()]);
 const page=location.data;if(page)return tenantMetadata({settings:website,fallbackBase:`https://${domain}`,path:`/${page.slug}`,title:page.page_title,description:page.meta_description,openGraphTitle:page.og_title,openGraphDescription:page.og_description});
 const categoryPage=category.data;if(categoryPage){const {data:items}=await db.from("inventory_items").select("category_id").eq("business_id",website.business_id).eq("active",true).eq("category_id",categoryPage.category_id).limit(1);return tenantMetadata({settings:website,fallbackBase:`https://${domain}`,path:`/${categoryPage.slug}`,title:categoryPage.seo_title||categoryPage.title,description:categoryPage.meta_description||categoryPage.intro,index:categoryPageIsIndexable(categoryPage.category_id,items??[])});}
 const promotionPage=promotion.data;if(promotionPage)return tenantMetadata({settings:website,fallbackBase:`https://${domain}`,path:`/${promotionPage.slug}`,title:promotionPage.headline,description:promotionPage.subheadline||`Check availability and book online.`});return{};
}

export default async function DomainLandingPage({params}:{params:Promise<{domain:string;promotionSlug:string}>}){
 const {domain,promotionSlug}=await params;
 const early=await verifiedVisualDomain(domain,promotionSlug);
 if(early)return <PublicVisualWebsite result={early.result} settings={early.settings} base="" fallback={`https://${domain}`}/>;
 const [record,db]=await Promise.all([loadPublishedBusinessWebsiteByDomain(domain,"/sites/domain/[domain]"),Promise.resolve(getSupabaseAdmin())]);
 if(!db||record.kind!=="ok")notFound();
 const visual=await publicVisualPage(record.settings.business_id,promotionSlug,"");
 if(visual)return <PublicVisualWebsite result={visual} settings={record.settings} base="" fallback={`https://${domain}`}/>;

 const site=record.site,businessId=record.settings.business_id;
 if(promotionSlug==="thanksgiving"&&businessId===COPPER_STATE_BOUNCE_BUSINESS_ID)return <>{site.metaPixelId&&<TenantMetaPixel pixelId={site.metaPixelId} defaultMeasurementEnabled={Boolean(site.metaPixelDefaultMeasurementEnabled)}/>} {site.bookingSlug&&<TenantBookingFunnelTracker businessSlug={site.bookingSlug} landingType="promotion" landingLabel="thanksgiving"/>}<ThanksgivingLanding bookingPath="/booking" websitePath="/" includeFunnelTracker={false}/></>;
 if(promotionSlug==="christmas"&&businessId===COPPER_STATE_BOUNCE_BUSINESS_ID)return <>{site.metaPixelId&&<TenantMetaPixel pixelId={site.metaPixelId} defaultMeasurementEnabled={Boolean(site.metaPixelDefaultMeasurementEnabled)}/>} {site.bookingSlug&&<TenantBookingFunnelTracker businessSlug={site.bookingSlug} landingType="promotion" landingLabel="christmas"/>}<ChristmasLanding bookingPath="/booking" websitePath="/" includeFunnelTracker={false}/></>;
 const [{data:promotion},{data:categoryPage},{data:locationPage},{data:marketingPage},{data:nearbyPages},{data:categoryPages},{data:items}]=await Promise.all([
  db.from("promotions").select("*,discounts(*)").eq("business_id",businessId).ilike("slug",promotionSlug).eq("landing_page_enabled",true).maybeSingle(),
  db.from("category_website_pages").select("*").eq("business_id",businessId).ilike("slug",promotionSlug).eq("status","published").maybeSingle(),
  db.from("business_location_pages").select("*").eq("business_id",businessId).ilike("slug",promotionSlug).eq("status","published").maybeSingle(),
  db.from("marketing_pages").select("*").eq("business_id",businessId).ilike("slug",promotionSlug).eq("status","published").maybeSingle(),
  db.from("business_location_pages").select("slug,city,state").eq("business_id",businessId).eq("status","published").neq("slug",promotionSlug).limit(6),
  db.from("category_website_pages").select("category_id,slug,title").eq("business_id",businessId).eq("status","published"),
  db.from("inventory_items").select("id,name,category,description,daily_price_cents,image_url,category_id").eq("business_id",businessId).eq("active",true),
 ]);
 if(promotion){
  const eligibility=await loadPromotionEligibility(db,businessId,promotion.discount_id);
  return <><TenantLandingSchema type="WebPage" name={promotion.headline} url={`https://${domain}/${promotion.slug}`} homeUrl={`https://${domain}`}/>{site.metaPixelId&&<TenantMetaPixel pixelId={site.metaPixelId} defaultMeasurementEnabled={Boolean(site.metaPixelDefaultMeasurementEnabled)}/>} {site.bookingSlug&&<TenantBookingFunnelTracker businessSlug={site.bookingSlug} landingType="promotion" landingId={promotion.id} landingLabel={promotion.slug}/>}<PromotionLanding promotion={promotion} business={site} items={filterPromotionInventory(items??[],promotion.discounts.applies_to,eligibility.eligibleIds)} baseBookingUrl="/booking" websiteUrl="/"/></>;
 }
 if(categoryPage){const packages=categoryLandingPackages(categoryPage,await loadPublicRentalPackages(db,businessId),items??[]);return <><TenantLandingSchema type="CollectionPage" name={categoryPage.title} url={`https://${domain}/${categoryPage.slug}`} homeUrl={`https://${domain}`}/>{site.metaPixelId&&<TenantMetaPixel pixelId={site.metaPixelId} defaultMeasurementEnabled={Boolean(site.metaPixelDefaultMeasurementEnabled)}/>} {site.bookingSlug&&<TenantBookingFunnelTracker businessSlug={site.bookingSlug} landingType="category" landingId={categoryPage.category_id} landingLabel={categoryPage.slug}/>}<CategoryLanding page={categoryPage} site={site} itemIds={publicLandingItems(categoryPage,items??[]).map(item=>item.id)} packages={packages} bookingUrl="/booking" websiteUrl="/" locationPages={nearbyPages??[]}/></>;}
 if(marketingPage)return <><TenantLandingSchema type="WebPage" name={marketingPage.title} url={`https://${domain}/${marketingPage.slug}`} homeUrl={`https://${domain}`}/>{site.bookingSlug&&<TenantBookingFunnelTracker businessSlug={site.bookingSlug} landingType="website" landingId={marketingPage.id} landingLabel={marketingPage.slug}/>}<MarketingPageLanding page={marketingPage} business={site} homeUrl="/"/></>;
 if(!locationPage)notFound();
 return <>{site.metaPixelId&&<TenantMetaPixel pixelId={site.metaPixelId} defaultMeasurementEnabled={Boolean(site.metaPixelDefaultMeasurementEnabled)}/>} {site.bookingSlug&&<TenantBookingFunnelTracker businessSlug={site.bookingSlug} landingType="location" landingId={locationPage.id} landingLabel={locationPage.slug}/>}<LocationLanding page={locationPage} business={site} websiteUrl="/" ctaUrl={site.bookingEnabled?"/booking":"/#contact"} nearbyPages={nearbyPages??[]} categoryPages={indexableCategoryPages(categoryPages??[],items??[])}/></>;
}
