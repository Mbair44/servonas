import {christmasBookingOpen,christmasRentalWindow,isThanksgivingInflatable} from "@/lib/thanksgivingRentalOffer";
import {notFound} from "next/navigation";
import Link from "next/link";
import type {Metadata} from "next";
import PartyRentalBookingClient from "@/components/PartyRentalBookingClient";
import {EmbeddedBookingBridge} from "@/components/EmbeddedBookingBridge";
import {TenantBookingFunnelTracker} from "@/components/TenantBookingFunnelTracker";
import {TenantMetaPixel} from "@/components/TenantMetaPixel";
import {TenantMetaInitiateCheckoutTracker} from "@/components/TenantMetaInitiateCheckoutTracker";
import {TemporarySiteUnavailable} from "@/components/TemporarySiteUnavailable";
import {loadPublishedBusinessWebsiteByDomain} from "@/lib/businessWebsite";
import {browserGoogleMapsApiKey} from "@/lib/googleMapsKey";
import {normalizeWebsiteDomain} from "@/lib/website";
import {loadPublicBookingData} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {tenantMetadata} from "@/lib/publicTenantSeo";

function parseCartState(value:string|undefined){
 if(!value)return undefined;
 try{
  const parsed=JSON.parse(value) as Record<string,unknown>;
  const next=Object.fromEntries(Object.entries(parsed).filter(([,quantity])=>Number.isFinite(Number(quantity))&&Number(quantity)>0).map(([itemId,quantity])=>[itemId,Math.max(0,Math.floor(Number(quantity)))]));
  return Object.keys(next).length?next:undefined;
 }catch{
  return undefined;
 }
}

function parseDateState(value:string|undefined){
 if(!value)return undefined;
 try{
  return JSON.parse(value) as {date?:string;endDate?:string;startTime?:string;endTime?:string};
 }catch{
  return undefined;
 }
}

export async function generateMetadata({params}:{params:Promise<{domain:string}>}):Promise<Metadata>{
 const raw=decodeURIComponent((await params).domain),domain=normalizeWebsiteDomain(raw);
 if(!domain)return {};
 const record=await loadPublishedBusinessWebsiteByDomain(domain,"/sites/domain/[domain]/booking");
 if(record.kind!=="ok")return {};
 return {...tenantMetadata({settings:record.settings,fallbackBase:`https://${domain}`,path:"/booking/checkout",title:`Complete Reservation | ${record.site.name}`,description:record.site.heroSubheading,index:false}),icons:record.site.logoUrl?{icon:[{url:record.site.logoUrl}],shortcut:record.site.logoUrl,apple:record.site.logoUrl}:undefined};
}


export default async function CustomDomainBookingCheckoutPage({params,searchParams}:{params:Promise<{domain:string}>;searchParams:Promise<{embed?:string;promotion?:string;sv_at?:string;cartState?:string;dateState?:string;offer?:string;meta_event_id?:string}>}){

 const raw=decodeURIComponent((await params).domain),domain=normalizeWebsiteDomain(raw);
 if(!domain)notFound();
 const record=await loadPublishedBusinessWebsiteByDomain(domain,"/sites/domain/[domain]/booking");
 if(record.kind==="not_found"||record.kind==="ok"&&!record.site.bookingSlug)notFound();
 if(record.kind==="unavailable")return <TemporarySiteUnavailable domain={domain} title="Checkout is temporarily unavailable." message="Please try again in a few minutes."/>;
 const bookingSlug=record.kind==="ok"?record.site.bookingSlug:null;
 if(!bookingSlug)notFound();
 const query=await searchParams;
 const embedded=query.embed==="1";
 const initialCartState=parseCartState(query.cartState);
 const initialDateState=parseDateState(query.dateState);
 const googleMapsApiKey=browserGoogleMapsApiKey();
 const data=await loadPublicBookingData(bookingSlug);
 if(!data)notFound();
 const {settings,businessName,bookingLogo,isPartyRental,rentalInventory,rentalCapacity,rentalUpsells,rentalOnlinePaymentsReady,rentalBlockedDates,schedule}=data;
 if(!isPartyRental)notFound();

 const metaEventId=/^initiatecheckout-[a-z0-9-]{20,100}$/i.test(query.meta_event_id??"")?query.meta_event_id:null;
 const metaItems=Object.entries(initialCartState??{}).map(([itemId,quantity])=>({item:rentalInventory.find(item=>item.id===itemId),quantity})).filter((entry):entry is {item:(typeof rentalInventory)[number];quantity:number}=>Boolean(entry.item));
 const metaItemCount=metaItems.reduce((sum,entry)=>sum+entry.quantity,0),metaValue=metaItems.reduce((sum,entry)=>sum+Number(entry.item.daily_price_cents??0)*entry.quantity,0)/100;

 return (
  <>{record.kind==="ok"&&record.site.metaPixelId&&<TenantMetaPixel pixelId={record.site.metaPixelId} defaultMeasurementEnabled={Boolean(record.site.metaPixelDefaultMeasurementEnabled)}/>} {metaEventId&&<TenantMetaInitiateCheckoutTracker eventId={metaEventId} contentIds={metaItems.map(entry=>entry.item.id)} numItems={metaItemCount} value={metaValue}/>} {embedded&&<EmbeddedBookingBridge/>}<TenantBookingFunnelTracker businessSlug={bookingSlug} initialSessionId={query.sv_at}/><main className={`public-booking public-booking-checkout${embedded?" embedded-booking":""}`} style={{"--booking-brand":settings.brand_color} as React.CSSProperties}>
   <section className="public-booking-card">
    {!embedded&&<header>
     {bookingLogo?<img src={bookingLogo} alt={`${businessName??"Business"} logo`}/>:<div className="booking-mark">{businessName?.slice(0,1)}</div>}
     <small>Reservation checkout</small>
     <h1>{businessName}</h1>
     <p>Review your party cart, confirm your event details, and finish booking.</p>
    </header>}


    {rentalInventory.length?<PartyRentalBookingClient holidayOffer={query.offer==="christmas"&&christmasBookingOpen(settings.business_id)?"christmas":query.offer==="thanksgiving"?"thanksgiving":undefined} packages={query.offer==="christmas"?[]:data.rentalPackages} fullDayRentalMessage={data.fullDayRentalMessage} cancellationPolicy={data.cancellationPolicy} businessSlug={bookingSlug} businessName={businessName??"this business"} contactPhone={data.businessPhone} inventory={query.offer==="christmas"&&christmasBookingOpen(settings.business_id)?rentalInventory.filter(isThanksgivingInflatable):rentalInventory} capacityByItem={rentalCapacity} blockedDates={rentalBlockedDates} relatedItems={rentalUpsells} schedule={schedule} timezone={settings.timezone??"America/Phoenix"} standardDurationMinutes={Number(settings.rental_duration_minutes??240)} standardRentalHours={Number(settings.standard_rental_hours??24)} allowMultiDay={Boolean(settings.allow_multi_day_rentals)} additionalDayPricingType={settings.additional_day_pricing_type??"full_price"} additionalDayDiscountPercent={Number(settings.additional_day_discount_percent??0)} additionalDayFlatRateCents={settings.additional_day_flat_rate_cents==null?null:Number(settings.additional_day_flat_rate_cents)} maxRentalDays={settings.max_rental_days==null?null:Number(settings.max_rental_days)} depositPercent={Number(settings.rental_deposit_percent??25)} onlinePaymentsReady={rentalOnlinePaymentsReady} googleMapsApiKey={googleMapsApiKey} initialPromotionCode={query.promotion} attributionSessionId={query.sv_at} initialCheckout catalogUrl="/booking" policyBasePath="" initialCartState={initialCartState} initialDateState={query.offer==="christmas"&&christmasBookingOpen(settings.business_id)?{...initialDateState,date:christmasRentalWindow().delivery,endDate:christmasRentalWindow().pickup}:initialDateState}/>:<div className="booking-empty">No rental items are available for online booking yet.</div>}

   </section>
   {!embedded&&<footer><Link href="/privacy">Privacy Policy</Link> · <Link href="/terms">Terms of Service</Link></footer>}
  </main></>
 );
}
