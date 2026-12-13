import Link from "next/link";
import {notFound} from "next/navigation";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {loadPublicBookingData} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {christmasRentalWindow} from "@/lib/thanksgivingRentalOffer";
import {TenantBookingFunnelTracker} from "@/components/TenantBookingFunnelTracker";
import {resolveRentalDatePrice} from "@/lib/rentalDatePricing";
import {addDays,zonedDateTimeToUtc} from "@/lib/bookingTime";
import {availableListingQuantity,requirementsForListing} from "@/lib/rentalSharedInventory";

const money=(cents:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(cents/100);
const displayDate=(value:string)=>new Date(`${value}T12:00:00`).toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"});
const activeReservationStatuses=["pending_payment","paid","confirmed"];

async function christmasAvailability(data:NonNullable<Awaited<ReturnType<typeof loadPublicBookingData>>>,db:NonNullable<ReturnType<typeof getSupabaseAdmin>>,dates:ReturnType<typeof christmasRentalWindow>){
 const timezone=data.settings.timezone??"America/Phoenix",bufferMinutes=Math.max(0,Number(data.settings.buffer_minutes??0));
 const startsAt=zonedDateTimeToUtc(dates.delivery,"00:00",timezone),endsAt=zonedDateTimeToUtc(addDays(dates.pickup,1),"00:00",timezone);
 const windowStart=new Date(startsAt.getTime()-bufferMinutes*60_000).toISOString(),windowEnd=new Date(endsAt.getTime()+bufferMinutes*60_000).toISOString();
 const resourceIds=[...new Set(data.rentalInventory.flatMap(item=>requirementsForListing(item).map(requirement=>requirement.inventoryItemId)))];
 const [reservations,holds]=await Promise.all([
  db.from("booking_inventory_reservations").select("resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at,bookings!inner(status)").eq("business_id",data.settings.business_id).in("bookings.status",activeReservationStatuses).in("resource_inventory_item_id",resourceIds).lt("rental_starts_at",windowEnd).gt("rental_ends_at",windowStart),
  db.from("booking_amendment_inventory_holds").select("resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at,booking_amendments!inner(status,expires_at)").eq("business_id",data.settings.business_id).in("booking_amendments.status",["pending_payment","payment_processing"]).gt("booking_amendments.expires_at",new Date().toISOString()).in("resource_inventory_item_id",resourceIds).lt("rental_starts_at",windowEnd).gt("rental_ends_at",windowStart),
 ]);
 if(reservations.error||holds.error){console.error("Christmas availability lookup failed",{reservationError:reservations.error?.message,holdError:holds.error?.message});return new Set<string>();}
 const usedByResource=new Map<string,number>();
 for(const row of [...(reservations.data??[]),...(holds.data??[])]){
  const reservationStart=new Date(row.rental_starts_at).getTime(),reservationEnd=new Date(row.rental_ends_at).getTime();
  if(!Number.isFinite(reservationStart)||!Number.isFinite(reservationEnd)||reservationStart>=endsAt.getTime()+bufferMinutes*60_000||reservationEnd<=startsAt.getTime()-bufferMinutes*60_000)continue;
  usedByResource.set(row.resource_inventory_item_id,(usedByResource.get(row.resource_inventory_item_id)??0)+Number(row.quantity??0));
 }
 const availableByResource=Object.fromEntries(resourceIds.map(id=>[id,Math.max(0,Number(data.rentalResourceCapacity?.[id]??0)-Number(usedByResource.get(id)??0))]));
 const businessBlocked=[dates.delivery,dates.christmas,dates.pickup].some(date=>data.rentalBlockedDates.includes(date));
 return new Set(data.rentalInventory.filter(item=>businessBlocked||requirementsForListing(item).some(requirement=>(data.rentalBlockedDatesByItem?.[requirement.inventoryItemId]??[]).some(date=>date>=dates.delivery&&date<=dates.pickup))||availableListingQuantity(item,availableByResource)<1).map(item=>item.id));
}

export async function ChristmasLanding({bookingPath="/book/copper-state-bounce",websitePath="/sites/copper-state-bounce",includeFunnelTracker=true}:{bookingPath?:string;websitePath?:string;includeFunnelTracker?:boolean}){
 const db=getSupabaseAdmin();if(!db)notFound();
 const data=await loadPublicBookingData("copper-state-bounce");if(!data?.rentalInventory.length)notFound();
 const dates=christmasRentalWindow(),booking=`${bookingPath}?offer=christmas&date=${dates.delivery}&endDate=${dates.pickup}`;
 const inflatables=data.rentalInventory.filter(item=>/bounce|slide|combo|obstacle|inflatable/i.test(`${item.name} ${item.category??""}`)).slice(0,6),featured=inflatables.length?inflatables:data.rentalInventory.slice(0,6);
 const [bookedItemIds,pricedFeatured]=await Promise.all([christmasAvailability(data,db,dates),Promise.all(featured.map(async item=>({...item,christmasPriceCents:(await resolveRentalDatePrice(db,{businessId:data.settings.business_id,rentalItemId:item.id,rentalDate:dates.christmas,timeZone:data.settings.timezone??"America/Phoenix"})).dateAdjustedBasePriceCents})))]);
 const startingPrice=Math.min(...pricedFeatured.map(item=>item.christmasPriceCents));
 return <main className="thanksgiving-landing christmas-landing">{includeFunnelTracker&&<TenantBookingFunnelTracker businessSlug="copper-state-bounce" landingType="campaign" landingId="christmas" landingLabel="Christmas inflatable special"/>}<header className="thanksgiving-nav"><Link href={websitePath} className="thanksgiving-brand">Copper State Bounce</Link><Link href={booking} className="thanksgiving-nav-cta">Book Christmas</Link></header><section className="thanksgiving-hero"><div className="thanksgiving-hero-copy"><span className="thanksgiving-kicker">Christmas special · December 2026</span><h1>Make Christmas break the one the kids talk about.</h1><p>Your inflatable is delivered Wednesday, so it&apos;s ready for Christmas Day — and we pick it up Saturday. More family fun, with one less thing on your plate.</p><p className="thanksgiving-starting-price"><span>Christmas rentals start at</span><strong>{money(startingPrice)}</strong><small>December 25, 2026 price · Wednesday delivery through Saturday pickup</small></p><div className="thanksgiving-actions"><Link href={booking}>Reserve for Christmas</Link><a href="#rentals">Choose an inflatable</a></div><p className="thanksgiving-note">{displayDate(dates.delivery)} delivery · {displayDate(dates.pickup)} pickup · one-day price</p></div><div className="thanksgiving-hero-art" aria-hidden="true"><div className="thanksgiving-sun"/><span>❄️</span><span>🎅</span><span>🎄</span><div className="thanksgiving-bounce"><i/><i/><i/><b>Christmas<br/>FUN</b></div></div></section><section className="thanksgiving-timeline"><article><b>Wednesday</b><span>We deliver and set up your inflatable.</span></article><i>→</i><article><b>Friday</b><span>Christmas Day fun starts in the backyard.</span></article><i>→</i><article><b>Saturday</b><span>We return for pickup after the holiday.</span></article></section><section className="thanksgiving-intro"><span>Built for the holiday break</span><h2>Four days of happy kids. One-day rental price.</h2><p>Give cousins, neighbors, and little ones a place to play while the grown-ups catch up, cook, and enjoy the holiday.</p></section><section className="thanksgiving-rentals" id="rentals"><header><div><span>Pick your favorite</span><h2>Christmas-ready inflatables</h2></div><Link href={booking}>See all rentals →</Link></header><div className="thanksgiving-rental-grid">{pricedFeatured.map(item=>{const itemUrl=`${booking}&item=${encodeURIComponent(item.id)}`,booked=bookedItemIds.has(item.id);return <article className={booked?"thanksgiving-rental-booked":undefined} key={item.id}>{item.image_url?<img src={item.image_url} alt={item.name}/>:<div className="thanksgiving-image-placeholder">🎈</div>}<div><span>{item.category||"Inflatable rental"}</span><h3>{item.name}</h3><p>{money(item.christmasPriceCents)} <small>for the Christmas special</small></p>{booked?<strong className="thanksgiving-booked-label">Already booked for Christmas</strong>:<Link href={itemUrl} data-inventory-item-id={item.id}>Choose this inflatable</Link>}</div></article>})}</div></section><section className="thanksgiving-final"><span>Ready when your family arrives</span><h2>Reserve your Christmas inflatable today.</h2><p>Dates are selected for Wednesday, December 23 delivery and Saturday, December 26 pickup. Qualifying inflatables are charged at the December 25, 2026 one-day price.</p><Link href={booking}>Reserve Christmas Week</Link></section></main>;
}
