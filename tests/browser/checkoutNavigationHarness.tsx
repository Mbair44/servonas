import {createRoot} from "react-dom/client";
import {EmbeddedBookingFrame} from "../../components/EmbeddedBookingFrame";
import {EmbeddedBookingBridge} from "../../components/EmbeddedBookingBridge";
import {CheckoutBrand} from "../../components/CheckoutProgress";
import PartyRentalBookingClient from "../../components/PartyRentalBookingClient";

const params=new URLSearchParams(location.search);
const mode=params.get("mode")??"furniture";
const visual=params.has("visual");
const packageIds=["10000000-0000-4000-8000-000000000001","10000000-0000-4000-8000-000000000002"];
const rentalId="20000000-0000-4000-8000-000000000001";
const packages=packageIds.map((id,index)=>({id,name:index?"Inflatable package":"Furniture package",description:null,imageUrl:null,category:"Packages",weekdayCents:10000,weekendCents:10000,individualValueCents:12000,components:[{name:index?"Bounce house":"Chair",quantity:1}]}));
const addonId="20000000-0000-4000-8000-000000000002";
const inventory=[{id:rentalId,name:"Table",category:"Furniture",description:null,daily_price_cents:1000,image_url:null,allow_quantity:true,stock_quantity:50},...(visual?[{id:addonId,name:"Extra chairs",category:"Furniture",description:null,daily_price_cents:500,image_url:null,allow_quantity:true,stock_quantity:50}]:[])];
const date=mode==="christmas"?"2027-12-23":"2027-06-15";

const booking=<PartyRentalBookingClient initialCheckout={params.has("checkout")} relatedItems={visual?{[rentalId]:[addonId]}:{}} businessSlug="test" businessName="Test Rentals" inventory={inventory} packages={packages} capacityByItem={{}} checkoutUrl={params.has("handoff")?"/checkout-target":undefined} onlinePaymentsReady={params.get("offline")!=="1"} depositPercent={Number(params.get("deposit")??25)} schedule={Object.fromEntries(Array.from({length:7},(_,day)=>[String(day),{start:"09:00",end:"18:00"}]))}
 initialPackageId={mode==="rental"?undefined:packageIds[mode==="inflatable"?1:0]} initialCartState={mode==="rental"||mode==="mixed"?{[rentalId]:1}:undefined}
 initialDateState={{date,endDate:mode==="christmas"?"2027-12-26":date,startTime:"09:00",endTime:"23:59"}}
 holidayOffer={mode==="christmas"?"christmas":undefined} seasonalWindow={mode==="christmas"?{deliveryDate:date,pickupDate:"2027-12-26"}:undefined}/>;
createRoot(document.getElementById("root")!).render(params.has("host")?<><div style={{height:150}}>Host header</div><EmbeddedBookingFrame src="/?mode=rental&visual=1&embedded=1" title="Booking"/></>:<>{params.has("embedded")&&<EmbeddedBookingBridge/>}{visual?
 <main className={`public-booking public-booking-checkout${params.has("embedded")?" embedded-booking":""}`}><section className="public-booking-card">
  {params.has("before")?<header><div className="booking-mark">T</div><small>Reservation checkout</small><h1>Test Rentals</h1><p>Review your party cart, confirm your event details, and finish booking.</p></header>:<CheckoutBrand name="Test Rentals" logo={null}/>}
  {booking}
 </section></main>:<><header className="sv-header" style={{height:72}}>Public navigation</header>{booking}</>}</>);
