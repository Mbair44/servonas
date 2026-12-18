import Link from "next/link";
import {connectStripe} from "@/app/app/[businessSlug]/settings/actions";
import type {SupabaseClient} from "@supabase/supabase-js";
import {CustomerSetupLayout} from "./CustomerSetupLayout";
import {SetupBrandPreview} from "./SetupBrandPreview";
import {SetupRentalPhoto} from "./SetupRentalPhoto";
import {WebsiteLaunchPreview} from "./WebsiteLaunchPreview";
import {suggestPlatformLabel} from "@/lib/platformSubdomain";
import {SetupTimeZone} from "./SetupTimeZone";
import {setupNavigate,saveSetupBrand,saveSetupRental,reviewSetupRental,saveSetupOperations,publishSetupWebsite,enableSetupBooking,reserveSetupAddress,editPublishedSetupWebsite} from "@/app/setup/rentalActions";
import {setupTitles,phase2cReadiness} from "@/lib/phase2cSetup";
import {stripePaymentsReady} from "@/lib/stripeConnect";

type Business={id:string;name:string;slug:string};
type State={journey:string;current_step:number;skipped_tasks:string[]};
function Nav({id,step,target,label,skip,exit}:{id:string;step:number;target:number;label:string;skip?:string;exit?:boolean}){
 return <form action={setupNavigate} className="setup-nav-form">
  <input type="hidden" name="business" value={id}/><input type="hidden" name="step" value={step}/>
  <input type="hidden" name="target" value={target}/>
  {skip&&<input type="hidden" name="skipped" value={skip}/>}
  {exit&&<input type="hidden" name="exit" value="yes"/>}
  <button className="text-button">{label}</button>
 </form>;
}
export async function RentalSetupWorkspace({db,business,state,requestedStep,identity,error}:{db:SupabaseClient;business:Business;state:State;requestedStep?:string;identity:string;error?:string}){
 const id=business.id,external=state.journey==="external";
 const requested=Number(requestedStep),step=Math.max(external?3:2,Math.min(5,Number.isInteger(requested)&&requested>=2?requested:state.current_step));
 const [site,items,drafts,setup,biz,booking,tax,delivery,account,count,address]=await Promise.all([
  db.from("business_website_settings").select("status,public_slug,guided_launch,hero_heading,hero_subheading,about_text,template_key,primary_color,secondary_color,typography_style").eq("business_id",id).maybeSingle(),
  db.from("inventory_items").select("id,name,active,daily_price_cents").eq("business_id",id).order("name"),
  db.from("customer_rental_drafts").select("item_id,reviewed_at").eq("business_id",id),
  db.from("customer_rental_setup").select("*").eq("business_id",id).maybeSingle(),
  db.from("businesses").select("city,state,timezone,display_name").eq("id",id).single(),
  db.from("booking_settings").select("rental_deposit_percent,enabled,public_slug").eq("business_id",id).maybeSingle(),
  db.from("business_billing_settings").select("tax_enabled,default_tax_rate_basis_points").eq("business_id",id).maybeSingle(),
  db.from("delivery_fee_settings").select("*").eq("business_id",id).maybeSingle(),
  db.from("business_payment_accounts").select("onboarding_status,charges_enabled,payouts_enabled").eq("business_id",id).eq("provider","stripe").maybeSingle(),
  db.from("bookings").select("id",{count:"exact",head:true}).eq("business_id",id),
  db.from("platform_website_subdomains").select("label").eq("business_id",id).maybeSingle()
 ]);
 if([site,items,drafts,setup,biz,booking,tax,delivery,account,address].some(r=>r.error))return <p role="alert">Setup could not be loaded. Refresh and try again.</p>;
 const s=setup.data,siteData=site.data,inventory=items.data??[],reviewed=new Set((drafts.data??[]).filter(d=>d.reviewed_at).map(d=>d.item_id));
 const stripe=Boolean(process.env.STRIPE_SECRET_KEY)&&stripePaymentsReady(account.data??{});
 const ready=phase2cReadiness({site:siteData?.status??null,external,active:inventory.filter(i=>i.active).length,
  operations:!!s?.operations_confirmed_at,tax:!!s?.tax_confirmed_at,agreement:!!s?.agreement_confirmed_at,
  timezone:!!s?.timezone_confirmed_at,payment:s?.payment_mode??null,deposit:Number(booking.data?.rental_deposit_percent??0),stripe,bookingEnabled:!!booking.data?.enabled,deliveryEnabled:!!delivery.data?.enabled});
 return <CustomerSetupLayout title={external&&step===5?"Activate booking":setupTitles[step-1]} identity={identity} step={step} external={external}>
  {error&&<p className="auth-error" role="alert">{error}</p>}
  <p className="setup-intro">Step {external?step-1:step} of {external?4:5} · {business.name}. Your changes are saved when you continue.</p>
  {step===2&&!external&&<form action={saveSetupBrand} className="setup-form">
   <input type="hidden" name="business" value={id}/>
   <SetupBrandPreview name={biz.data?.display_name??business.name} primary={siteData?.primary_color??"#2563eb"} secondary={siteData?.secondary_color??"#1f2a44"} template={siteData?.template_key??"modern"} typography={siteData?.typography_style??"sans"}/>
   <label>Logo <small>Optional · JPG, PNG or WebP, up to 5 MB</small><input type="file" name="logo" accept="image/jpeg,image/png,image/webp"/></label>
   <p>Styles use the existing website templates. More designs are planned.</p>
   <button className="sv-button">Save and continue</button>
  </form>}
  {step===3&&<>
   <form action={saveSetupRental} className="setup-form">
    <input type="hidden" name="business" value={id}/><input type="hidden" name="request" value={crypto.randomUUID()}/>
    <label>Product name<input name="name" required maxLength={120} placeholder="e.g. Castle bounce house"/></label>
    <label>Category<input name="category" required maxLength={80} placeholder="e.g. Bounce houses"/></label>
    <div className="setup-grid"><label>Daily rental price ($)<input name="price" type="number" min="0" max="100000" step=".01" required/></label>
    <label>Available quantity<input name="quantity" type="number" min="1" max="10000" step="1" required/></label></div>
    <SetupRentalPhoto slug={business.slug}/><p>New rentals stay in draft until you review safety and booking details.</p>
    <button className="sv-button">Save rental draft</button>
   </form>
   {inventory.length>0&&<section className="setup-readiness"><h3>Your rentals</h3>{inventory.map(item=><div className="setup-workspace" key={item.id}>
    <strong>{item.name}</strong> · {item.active?"Active":"Draft"}
    {!reviewed.has(item.id)&&(drafts.data??[]).some(d=>d.item_id===item.id)&&<form action={reviewSetupRental} className="setup-form">
     <input type="hidden" name="business" value={id}/><input type="hidden" name="item" value={item.id}/>
     <label>Electrical outlets required<input name="outlets" type="number" min="0" max="100" step="1" required placeholder="Enter 0 if none"/></label>
     <label>Is a paid operator required?<select name="operator" required defaultValue=""><option value="">Choose</option><option value="no">No</option><option value="yes">Yes, configured in inventory</option></select></label>
     <Link href={`/app/${business.slug}/rental-inventory`}>Configure advanced rental details</Link>
     <label><input type="checkbox" name="confirm" required/> I reviewed safety and booking requirements for this rental.</label>
     <button className="sv-button">Activate rental</button>
    </form>}
   </div>)}</section>}
   <Nav id={id} step={3} target={4} label="Continue to operations" skip={inventory.length?undefined:"inventory"}/>
  </>}
  {step===4&&<form action={saveSetupOperations} className="setup-form">
   <input type="hidden" name="business" value={id}/>
   {external&&<Link href={`/setup?business=${id}&step=3`}>Add or review rentals</Link>}
   <fieldset><legend>Rental pricing</legend><p>Calendar day rentals; additional days use the full daily rate.</p>
    <input type="hidden" name="period" value="calendar_day"/>
    <label>Deposit (%)<input name="deposit" type="number" min="0" max="100" step=".01" required defaultValue={s?Number(booking.data?.rental_deposit_percent??50):50}/></label>
    <small>Remaining balance is due on delivery. Confirm your collection procedure.</small>
   </fieldset>
   <SetupTimeZone city={biz.data?.city??""} state={biz.data?.state??""} timezone={biz.data?.timezone??null} confirmed={!!s?.timezone_confirmed_at}/>
   <fieldset><legend>Business hours</legend><div className="setup-grid">
    <label>Opens daily<input name="opens" type="time" defaultValue="08:00" required/></label>
    <label>Closes daily<input name="closes" type="time" defaultValue="20:00" required/></label></div></fieldset>
   <fieldset><legend>Pickup and delivery</legend>
    <label><input type="checkbox" name="pickup" defaultChecked={s?.pickup_preference??false}/> Record pickup preference (online pickup is not yet available)</label>
    <label><input type="checkbox" name="delivery" defaultChecked={delivery.data?.enabled??false}/> Offer delivery</label>
    <details><summary>Delivery area and charges</summary>
     <label>Starting street address<input name="address" defaultValue={delivery.data?.origin_address_line1??""}/></label>
     <div className="setup-grid"><label>City<input name="cityDelivery" defaultValue={delivery.data?.origin_city??""}/></label>
     <label>State<input name="state" maxLength={2} defaultValue={delivery.data?.origin_state??""}/></label></div>
     <label>ZIP code<input name="zip" defaultValue={delivery.data?.origin_postal_code??""}/></label>
     <div className="setup-grid"><label>Maximum miles<input type="number" min="1" step=".01" name="maxMiles" defaultValue={delivery.data?.maximum_distance_miles??""}/></label>
     <label>Charge per mile ($)<input type="number" min="0" step=".01" name="mileRate" defaultValue={delivery.data?Number(delivery.data.per_mile_rate_cents??0)/100:""}/></label></div>
     <small>Outside the area, request a quote. Online activation currently requires delivery; pickup is recorded as a preference.</small>
    </details>
   </fieldset>
   <fieldset><legend>Tax and agreement</legend>
    <label><input name="taxEnabled" type="checkbox" defaultChecked={tax.data?.tax_enabled??false}/> Apply manual sales tax</label>
    <label>Tax rate (%)<input name="taxRate" type="number" min="0" max="100" step=".01" required defaultValue={Number(tax.data?.default_tax_rate_basis_points??0)/100}/></label>
    <label>Rental agreement<select name="agreement" required defaultValue={s?.agreement_choice??""}><option value="">Choose</option>
     <option value="none">No agreement required</option>{!external&&<option value="existing">Use the current website waiver</option>}</select></label>
    <Link href={`/app/${business.slug}/settings`}>Review business settings</Link>
   </fieldset>
   <fieldset><legend>Payment methods</legend><label>Payment setup<select name="payment" required defaultValue={s?.payment_mode??"later"}>
    <option value="later">Set up later</option><option value="manual">Manual payments / invoice later</option><option value="stripe">Stripe Connect</option>
   </select></label><p>A positive deposit requires a ready Stripe account for online reservations. Manual invoice-later requires an explicitly confirmed 0% deposit.</p>
    <Link href={`/app/${business.slug}/settings`}>Open payment settings</Link>
   </fieldset>
   <fieldset><legend>Confirm before applying</legend>
    {([["confirmOperations","I confirm rental pricing, hours and fulfillment."],["confirmTimezone","I confirm the business time zone."],
      ["confirmTax","I confirm the tax treatment and rate."],["confirmAgreement","I confirm the agreement choice."],["confirmPayment","I confirm the deposit and payment choice."]] as const).map(([key,label])=>
      <label key={key}><input type="checkbox" name={key} required/> {label}</label>)}
   </fieldset><button className="sv-button">Save and continue</button>
  </form>}
  {step===5&&<section className="setup-readiness"><h2>Launch checklist</h2><ul>
   <li>Website: {ready.website}</li><li>Bookings: {ready.booking?"Enabled":"Complete setup and enable bookings"}</li>
   <li>Online payments: {ready.online?"Ready":"Connect and verify Stripe when needed"}</li>
   <li>First booking: {count.error?"Unavailable":(count.count??0)>0?"Received":"Pending"}</li>
  </ul>
   {!external&&<p>Website publishing does not require Stripe. Online booking and payment activation are separate.</p>}
   {external&&<Link href={`/setup?business=${id}&step=3`}>Add or review rentals</Link>}
   {!external&&siteData&&<>
    <WebsiteLaunchPreview slug={business.slug}/>
    {siteData.status==="published"&&<p>Public website: <Link href={`/sites/${siteData.public_slug}`}>Published website</Link></p>}
    {!address.data&&<form action={reserveSetupAddress} className="setup-form">
     <input type="hidden" name="business" value={id}/>
     <label>Suggested free address<input name="label" defaultValue={suggestPlatformLabel(business.name)} required minLength={3} maxLength={50}/></label>
     <small>Reserve a unique name. It becomes reachable only after platform routing and TLS are enabled.</small>
     <button className="text-button">Check and reserve address</button>
    </form>}
    {address.data&&<p>Reserved: {address.data.label}.servonas.com · {process.env.SERVONAS_SUBDOMAINS_ENABLED==="true"?"Routing enabled":"Awaiting platform activation"}</p>}
    {siteData.status==="published"&&siteData.guided_launch&&<details><summary>Edit published website content</summary>
     <form action={editPublishedSetupWebsite} className="setup-form"><input type="hidden" name="business" value={id}/>
      <label>Headline<input name="heading" required maxLength={180} defaultValue={siteData.hero_heading??business.name}/></label>
      <label>Subheading<textarea name="subheading" maxLength={500} defaultValue={siteData.hero_subheading??""}/></label>
      <label>About<textarea name="about" maxLength={4000} defaultValue={siteData.about_text??""}/></label>
      <label><input type="checkbox" name="confirm" required/> Apply these changes to the live website.</label>
      <button className="sv-button">Save live content</button>
     </form>
    </details>}
    {siteData.status!=="published"&&<form action={publishSetupWebsite} className="setup-form"><input type="hidden" name="business" value={id}/>
     <label><input type="checkbox" name="confirm" required/> I reviewed the website and want to publish.</label><button className="sv-button">Publish website</button>
    </form>}</>}
   {external&&ready.booking&&<p>External booking link: <Link href={`/book/${booking.data?.public_slug??business.slug}`}>Open booking page</Link></p>}
   {ready.booking&&<p>Bookings are enabled.</p>}
   {!booking.data?.enabled&&<form action={enableSetupBooking} className="setup-form">
    <input type="hidden" name="business" value={id}/>
    <label><input type="checkbox" name="confirm" required/> Enable booking using the confirmed settings.</label>
    <button className="sv-button">Enable bookings</button>
   </form>}
   {!stripe&&<form action={connectStripe.bind(null,business.slug)}><button className="text-button">Connect Stripe</button></form>}
   <Link href={`/app/${business.slug}/booking`}>Review booking settings</Link>
  </section>}
  <div className="setup-navigation">
   {external&&step===4?<Link href={`/setup?business=${id}&step=3`}>Back to rentals</Link>:
    step>(external?4:2)&&<Nav id={id} step={step} target={step-1} label="Back"/>}
   {step===2&&<Nav id={id} step={2} target={3} label="Skip branding" skip="logo"/>}
   {step===4&&<Nav id={id} step={4} target={5} label="Leave operations for later" skip="operations"/>}
   <Nav id={id} step={step} target={external&&step===3?4:step} label="Save checkpoint and exit" exit/>
  </div>
 </CustomerSetupLayout>;
}
