import {createRoot} from "react-dom/client";
import PartyRentalBookingClient from "../../components/PartyRentalBookingClient";

const params=new URLSearchParams(location.search);
const mode=params.get("mode")??"furniture";
const packageIds=["10000000-0000-4000-8000-000000000001","10000000-0000-4000-8000-000000000002"];
const rentalId="20000000-0000-4000-8000-000000000001";
const packages=packageIds.map((id,index)=>({id,name:index?"Inflatable package":"Furniture package",description:null,imageUrl:null,category:"Packages",weekdayCents:10000,weekendCents:10000,individualValueCents:12000,components:[{name:index?"Bounce house":"Chair",quantity:1}]}));
const inventory=[{id:rentalId,name:"Table",category:"Furniture",description:null,daily_price_cents:1000,image_url:null,allow_quantity:true,stock_quantity:50}];
const date=mode==="christmas"?"2027-12-23":"2027-06-15";
createRoot(document.getElementById("root")!).render(<><header className="sv-header" style={{height:72}}>Public navigation</header>
 <PartyRentalBookingClient businessSlug="test" businessName="Test Rentals" inventory={inventory} packages={packages} capacityByItem={{}} checkoutUrl={params.has("handoff")?"/checkout-target":undefined} onlinePaymentsReady={params.get("offline")!=="1"} depositPercent={Number(params.get("deposit")??25)} schedule={Object.fromEntries(Array.from({length:7},(_,day)=>[String(day),{start:"09:00",end:"18:00"}]))}
 initialPackageId={mode==="rental"?undefined:packageIds[mode==="inflatable"?1:0]} initialCartState={mode==="rental"||mode==="mixed"?{[rentalId]:1}:undefined}
 initialDateState={{date,endDate:mode==="christmas"?"2027-12-26":date,startTime:"09:00",endTime:"23:59"}}
 holidayOffer={mode==="christmas"?"christmas":undefined} seasonalWindow={mode==="christmas"?{deliveryDate:date,pickupDate:"2027-12-26"}:undefined}/>
 </>);
