import {loadSeasonalFurnitureOffer,eligibleSeasonalFurniturePackages,seasonalPackagePrice} from "@/lib/seasonalFurnitureOffer";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {loadPublicRentalPackages} from "@/lib/publicRentalPackages";
import {christmasBookingOpen,christmasRentalWindow,isThanksgivingInflatable} from "@/lib/thanksgivingRentalOffer";
import {notFound} from "next/navigation";
import Link from "next/link";
import type {Metadata} from "next";
import PublicBookingForm from "@/components/PublicBookingForm";
import PartyRentalBookingClient from "@/components/PartyRentalBookingClient";
import {EmbeddedBookingBridge} from "@/components/EmbeddedBookingBridge";
import {TenantBookingFunnelTracker} from "@/components/TenantBookingFunnelTracker";
import {TenantMetaPixel} from "@/components/TenantMetaPixel";
import {TemporarySiteUnavailable} from "@/components/TemporarySiteUnavailable";
import {loadPublishedBusinessWebsiteByDomain} from "@/lib/businessWebsite";
import {browserGoogleMapsApiKey} from "@/lib/googleMapsKey";
import {normalizeWebsiteDomain} from "@/lib/website";
import {submitPublicBooking} from "@/app/book/[businessSlug]/actions";
import {loadPublicBookingData} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {tenantMetadata} from "@/lib/publicTenantSeo";

export const dynamic="force-dynamic";

export async function generateMetadata({params}:{params:Promise<{domain:string}>}):Promise<Metadata>{
 const raw=decodeURIComponent((await params).domain),domain=normalizeWebsiteDomain(raw);
 if(!domain)return {};
 const record=await loadPublishedBusinessWebsiteByDomain(domain,"/sites/domain/[domain]/booking");
 if(record.kind!=="ok")return {};
 return {...tenantMetadata({settings:record.settings,fallbackBase:`https://${domain}`,path:"/booking",title:`Book Online | ${record.site.name}`,description:record.site.heroSubheading,index:false}),icons:record.site.logoUrl?{icon:[{url:record.site.logoUrl}],shortcut:record.site.logoUrl,apple:record.site.logoUrl}:undefined};
}

export default async function CustomDomainBookingPage({params,searchParams}:{params:Promise<{domain:string}>;searchParams:Promise<{error?:string;embed?:string;item?:string;promotion?:string;promotionId?:string;returnTo?:string;sv_at?:string;checkout?:string;checkoutUrl?:string;date?:string;endDate?:string;startTime?:string;endTime?:string;offer?:string;package?:string}>}){
 const raw=decodeURIComponent((await params).domain),domain=normalizeWebsiteDomain(raw);
 if(!domain)notFound();
 const record=await loadPublishedBusinessWebsiteByDomain(domain,"/sites/domain/[domain]/booking");
 if(record.kind==="not_found"||record.kind==="ok"&&!record.site.bookingSlug)notFound();
 if(record.kind==="unavailable")return <TemporarySiteUnavailable domain={domain} title="Online booking is temporarily unavailable." message="Please try again in a few minutes."/>;
 const bookingSlug=record.kind==="ok"?record.site.bookingSlug:null;
 if(!bookingSlug)notFound();
 const query=await searchParams;
 const embedded=query.embed==="1";
 const googleMapsApiKey=browserGoogleMapsApiKey();
 const data=await loadPublicBookingData(bookingSlug,query.promotion,query.promotionId);
 if(!data)notFound();
 const {settings,services,schedule,businessName,bookingLogo,isPartyRental,rentalInventory,rentalCapacity,rentalUpsells,rentalOnlinePaymentsReady,rentalBlockedDates}=data;
  const seasonalDb=query.offer==="christmas"?getSupabaseAdmin():null;
  const furnitureOffer=seasonalDb?await loadSeasonalFurnitureOffer(seasonalDb,settings.business_id,"christmas",settings.timezone??"America/Phoenix").catch(error=>{console.error("Seasonal furniture offer could not load",{error});return null;}):null;
  const furniturePackages=furnitureOffer?eligibleSeasonalFurniturePackages(await loadPublicRentalPackages(seasonalDb!,settings.business_id).catch(error=>{console.error("Seasonal furniture packages could not load",{error});return [];}),data.rentalInventory).map(pkg=>{const price=seasonalPackagePrice(pkg,furnitureOffer!,furnitureOffer!.deliveryDate,furnitureOffer!.pickupDate,{standardRentalHours:24,allowMultiDay:Boolean(settings.allow_multi_day_rentals),additionalDayPricingType:settings.additional_day_pricing_type??"full_price",additionalDayDiscountPercent:Number(settings.additional_day_discount_percent??0),additionalDayFlatRateCents:settings.additional_day_flat_rate_cents==null?null:Number(settings.additional_day_flat_rate_cents),maxRentalDays:null}).unitPriceCents;return {...pkg.card,weekdayCents:price,weekendCents:price};}):[];

 return (
  <>{record.kind==="ok"&&record.site.metaPixelId&&<TenantMetaPixel pixelId={record.site.metaPixelId} defaultMeasurementEnabled={Boolean(record.site.metaPixelDefaultMeasurementEnabled)}/>} {embedded&&<EmbeddedBookingBridge/>}<TenantBookingFunnelTracker businessSlug={bookingSlug} initialSessionId={query.sv_at}/><main className={`public-booking${embedded?" embedded-booking":""}`} style={{"--booking-brand":settings.brand_color} as React.CSSProperties}>
   <section className="public-booking-card">
    {!embedded&&<header>
     {bookingLogo?<img src={bookingLogo} alt={`${businessName??"Business"} logo`}/>:<div className="booking-mark">{businessName?.slice(0,1)}</div>}
     <small>Online booking</small>
     <h1>{businessName}</h1>
     <p>{settings.welcome_message}</p>
    </header>}

    {query.error&&<div className="workspace-notice error">{query.error}</div>}
    {isPartyRental?(
     rentalInventory.length?<PartyRentalBookingClient rentalMinimumRule={data.rentalMinimumRule} packages={query.offer==="christmas"?furniturePackages:data.rentalPackages} fullDayRentalMessage={data.fullDayRentalMessage} cancellationPolicy={data.cancellationPolicy} businessSlug={bookingSlug} businessName={businessName??"this business"} contactPhone={data.businessPhone} inventory={query.offer==="christmas"&&christmasBookingOpen(settings.business_id)?rentalInventory.filter(isThanksgivingInflatable):rentalInventory} capacityByItem={rentalCapacity} blockedDates={rentalBlockedDates} relatedItems={rentalUpsells} schedule={schedule} timezone={settings.timezone??"America/Phoenix"} standardDurationMinutes={Number(settings.rental_duration_minutes??240)} standardRentalHours={Number(settings.standard_rental_hours??24)} allowMultiDay={Boolean(settings.allow_multi_day_rentals)} additionalDayPricingType={settings.additional_day_pricing_type??"full_price"} additionalDayDiscountPercent={Number(settings.additional_day_discount_percent??0)} additionalDayFlatRateCents={settings.additional_day_flat_rate_cents==null?null:Number(settings.additional_day_flat_rate_cents)} maxRentalDays={settings.max_rental_days==null?null:Number(settings.max_rental_days)} depositPercent={Number(settings.rental_deposit_percent??25)} onlinePaymentsReady={rentalOnlinePaymentsReady} googleMapsApiKey={googleMapsApiKey} initialItemId={query.item&&rentalInventory.some(item=>item.id===query.item)?query.item:undefined} initialPackageId={furniturePackages.some(pkg=>pkg.id===query.package)?query.package:undefined} seasonalWindow={furnitureOffer?{deliveryDate:furnitureOffer.deliveryDate,pickupDate:furnitureOffer.pickupDate}:undefined} initialPromotionCode={query.promotion} attributionSessionId={query.sv_at} initialCheckout={query.checkout==="1"} checkoutUrl={query.checkoutUrl??"/booking/checkout"} catalogUrl="/booking" policyBasePath="" initialDateState={{date:query.offer==="christmas"?(furnitureOffer?.deliveryDate??(christmasBookingOpen(settings.business_id)?christmasRentalWindow().delivery:query.date)):query.date,endDate:query.offer==="christmas"?(furnitureOffer?.pickupDate??(christmasBookingOpen(settings.business_id)?christmasRentalWindow().pickup:query.endDate)):query.endDate,startTime:query.startTime,endTime:query.endTime}} holidayOffer={query.offer==="christmas"&&(christmasBookingOpen(settings.business_id)||Boolean(furnitureOffer))?"christmas":query.offer==="thanksgiving"?"thanksgiving":undefined}/>:query.promotion?<div className="booking-empty"><h2>We couldn&apos;t load this offer&apos;s rentals.</h2><p>Return to the offer and try again, or choose another promotional rental.</p><a className="button" href={query.returnTo||"/"}>Back to the offer</a></div>:<div className="booking-empty">No rental items are available for online booking yet.</div>
    ):!services?.length?(
     <div className="booking-empty">No services are available for online booking yet.</div>
    ):(
     <PublicBookingForm action={submitPublicBooking.bind(null,bookingSlug)} services={services} schedule={schedule} collectAddress={Boolean(settings.collect_address)} intakeQuestions={settings.intake_questions??[]} businessName={businessName??"this business"} maximumDaysAhead={Number(settings.maximum_days_ahead??60)} googleMapsApiKey={googleMapsApiKey} publicSlug={bookingSlug} timezone={settings.timezone??"America/Phoenix"} embedded={embedded} policyBasePath=""/>
    )}
   </section>
   {!embedded&&<footer><Link href="/privacy">Privacy Policy</Link> · <Link href="/terms">Terms of Service</Link></footer>}
  </main></>
 );
}
