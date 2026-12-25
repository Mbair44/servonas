import {loadSeasonalFurnitureOffer,eligibleSeasonalFurniturePackages,seasonalPackagePrice} from "@/lib/seasonalFurnitureOffer";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {loadPublicRentalPackages} from "@/lib/publicRentalPackages";
import {christmasBookingOpen,christmasRentalWindow,isThanksgivingInflatable} from "@/lib/thanksgivingRentalOffer";
import { notFound } from "next/navigation";
import Link from "next/link";
import PublicBookingForm from "@/components/PublicBookingForm";
import PartyRentalBookingClient from "@/components/PartyRentalBookingClient";
import { submitPublicBooking } from "./actions";
import type {Metadata} from "next";
import {EmbeddedBookingBridge} from "@/components/EmbeddedBookingBridge";
import {TenantBookingFunnelTracker} from "@/components/TenantBookingFunnelTracker";
import {browserGoogleMapsApiKey} from "@/lib/googleMapsKey";
import {verifyLiveWebsiteBooking} from "@/lib/website-builder/booking-server";
import {loadPublicBookingData} from "./loadPublicBookingData";
import {TenantMetaPixel} from "@/components/TenantMetaPixel";

export const dynamic = "force-dynamic";

export async function generateMetadata({params}:{params:Promise<{businessSlug:string}>}):Promise<Metadata>{
  const {businessSlug}=await params,data=await loadPublicBookingData(businessSlug);
  if(!data)return {};
  return {title:`Book Online | ${data.businessName??"Business"}`,robots:{index:false,follow:true},icons:data.bookingLogo?{icon:[{url:data.bookingLogo}],shortcut:data.bookingLogo,apple:data.bookingLogo}:undefined};
}

export default async function PublicBookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ businessSlug: string }>;
  searchParams: Promise<{ wb?:string;error?: string; embed?: string; item?: string; promotion?: string; promotionId?:string; returnTo?:string; sv_at?: string; checkout?: string; checkoutUrl?: string; date?:string; endDate?:string; startTime?:string; endTime?:string; offer?:string;package?:string }>;
}) {
  const { businessSlug } = await params;
  const query = await searchParams;
  const embedded = query.embed === "1";
  const googleMapsApiKey=browserGoogleMapsApiKey();
  const data=await loadPublicBookingData(businessSlug,query.promotion,query.promotionId);
  if (!data) notFound();
  if(query.wb!==undefined&&!await verifyLiveWebsiteBooking(query.wb,businessSlug,data.settings.business_id))notFound();
  const {settings,services,schedule,businessName,bookingLogo,metaPixelId,metaPixelDefaultMeasurementEnabled,isPartyRental,rentalInventory,rentalCapacity,rentalUpsells,rentalOnlinePaymentsReady,rentalBlockedDates}=data;
  const seasonalDb=query.offer==="christmas"?getSupabaseAdmin():null;
  const furnitureOffer=seasonalDb?await loadSeasonalFurnitureOffer(seasonalDb,settings.business_id,"christmas",settings.timezone??"America/Phoenix").catch(error=>{console.error("Seasonal furniture offer could not load",{error});return null;}):null;
  const furniturePackages=furnitureOffer?eligibleSeasonalFurniturePackages(await loadPublicRentalPackages(seasonalDb!,settings.business_id).catch(error=>{console.error("Seasonal furniture packages could not load",{error});return [];}),data.rentalInventory).map(pkg=>{const price=seasonalPackagePrice(pkg,furnitureOffer!,furnitureOffer!.deliveryDate,furnitureOffer!.pickupDate,{standardRentalHours:24,allowMultiDay:Boolean(settings.allow_multi_day_rentals),additionalDayPricingType:settings.additional_day_pricing_type??"full_price",additionalDayDiscountPercent:Number(settings.additional_day_discount_percent??0),additionalDayFlatRateCents:settings.additional_day_flat_rate_cents==null?null:Number(settings.additional_day_flat_rate_cents),maxRentalDays:null}).unitPriceCents;return {...pkg.card,weekdayCents:price,weekendCents:price};}):[];

  return (
    <>{metaPixelId&&<TenantMetaPixel pixelId={metaPixelId} defaultMeasurementEnabled={metaPixelDefaultMeasurementEnabled}/>} {embedded&&<EmbeddedBookingBridge/>}<TenantBookingFunnelTracker businessSlug={businessSlug} initialSessionId={query.sv_at}/><main
      className={`public-booking${embedded ? " embedded-booking" : ""}`}
      style={{ "--booking-brand": settings.brand_color } as React.CSSProperties}
    >
      <section className="public-booking-card">
        {!embedded && <header>
          {bookingLogo ? (
            <img src={bookingLogo} alt={`${businessName ?? "Business"} logo`} />
          ) : (
            <div className="booking-mark">{businessName?.slice(0, 1)}</div>
          )}
          <small>Online booking</small>
          <h1>{businessName}</h1>
          <p>{settings.welcome_message}</p>
        </header>}

        {query.error && <div className="workspace-notice error">{query.error}</div>}
        {isPartyRental ? (
          rentalInventory.length ? <PartyRentalBookingClient rentalMinimumRule={data.rentalMinimumRule} packages={query.offer==="christmas"?furniturePackages:data.rentalPackages} fullDayRentalMessage={data.fullDayRentalMessage} cancellationPolicy={data.cancellationPolicy} businessSlug={businessSlug} websiteBookingProof={query.wb} businessName={businessName ?? "this business"} contactPhone={data.businessPhone} inventory={query.offer==="christmas"&&christmasBookingOpen(settings.business_id)?rentalInventory.filter(isThanksgivingInflatable):rentalInventory} capacityByItem={rentalCapacity} blockedDates={rentalBlockedDates} relatedItems={rentalUpsells} schedule={schedule} timezone={settings.timezone??"America/Phoenix"} standardDurationMinutes={Number(settings.rental_duration_minutes??240)} standardRentalHours={Number(settings.standard_rental_hours??24)} allowMultiDay={Boolean(settings.allow_multi_day_rentals)} additionalDayPricingType={settings.additional_day_pricing_type??"full_price"} additionalDayDiscountPercent={Number(settings.additional_day_discount_percent??0)} additionalDayFlatRateCents={settings.additional_day_flat_rate_cents==null?null:Number(settings.additional_day_flat_rate_cents)} maxRentalDays={settings.max_rental_days==null?null:Number(settings.max_rental_days)} depositPercent={Number(settings.rental_deposit_percent??25)} onlinePaymentsReady={rentalOnlinePaymentsReady} googleMapsApiKey={googleMapsApiKey} initialItemId={query.item&&rentalInventory.some(item=>item.id===query.item)?query.item:undefined} initialPackageId={furniturePackages.some(pkg=>pkg.id===query.package)?query.package:undefined} seasonalWindow={furnitureOffer?{deliveryDate:furnitureOffer.deliveryDate,pickupDate:furnitureOffer.pickupDate}:undefined} initialPromotionCode={query.promotion} attributionSessionId={query.sv_at} initialCheckout={query.checkout==="1"} checkoutUrl={query.checkoutUrl} catalogUrl={`/book/${businessSlug}`} initialDateState={{date:query.offer==="christmas"?(furnitureOffer?.deliveryDate??(christmasBookingOpen(settings.business_id)?christmasRentalWindow().delivery:query.date)):query.date,endDate:query.offer==="christmas"?(furnitureOffer?.pickupDate??(christmasBookingOpen(settings.business_id)?christmasRentalWindow().pickup:query.endDate)):query.endDate,startTime:query.startTime,endTime:query.endTime}} holidayOffer={query.offer==="christmas"&&(christmasBookingOpen(settings.business_id)||Boolean(furnitureOffer))?"christmas":query.offer==="thanksgiving"?"thanksgiving":undefined} /> : query.promotion?<div className="booking-empty"><h2>We couldn&apos;t load this offer&apos;s rentals.</h2><p>Return to the offer and try again, or choose another promotional rental.</p><a className="button" href={query.returnTo||`/sites/${businessSlug}`}>Back to the offer</a></div>:<div className="booking-empty">No rental items are available for online booking yet.</div>
        ) : !services?.length ? (
          <div className="booking-empty">No services are available for online booking yet.</div>
        ) : (
          <PublicBookingForm
            action={submitWebsiteAwareBooking.bind(null,businessSlug,query.wb)}
            services={services}
            schedule={schedule}
            collectAddress={Boolean(settings.collect_address)}
            intakeQuestions={settings.intake_questions ?? []}
            businessName={businessName ?? "this business"}
            maximumDaysAhead={Number(settings.maximum_days_ahead ?? 60)}
            googleMapsApiKey={googleMapsApiKey}
            publicSlug={businessSlug}
            timezone={settings.timezone ?? "America/Phoenix"}
            embedded={embedded}
          />
        )}
      </section>
      {!embedded&&<footer><Link href={`/book/${businessSlug}/privacy`}>Privacy Policy</Link> · <Link href={`/book/${businessSlug}/terms`}>Text Messaging Terms</Link></footer>}
    </main></>
  );
}

async function submitWebsiteAwareBooking(slug:string,proof:string|undefined,previous:Awaited<ReturnType<typeof submitPublicBooking>>,form:FormData){
 "use server";
 return submitPublicBooking(slug,previous,form,proof);
}
