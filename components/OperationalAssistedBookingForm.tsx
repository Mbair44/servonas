"use client";
import {useState,useTransition} from "react";
import {useRouter} from "next/navigation";
import {createEmergencyAssistedBooking} from "@/app/app/[businessSlug]/assisted-booking/actions";

type Item={id:string;name:string;allow_quantity:boolean;stock_quantity:number};
export function OperationalAssistedBookingForm({slug,items,requestKey}:{slug:string;items:Item[];requestKey:string}){
 const router=useRouter(),[pending,start]=useTransition(),[error,setError]=useState("");
 const [quantities,setQuantities]=useState<Record<string,number>>({});
 return <form onSubmit={e=>{
  e.preventDefault();const form=new FormData(e.currentTarget);
  const lines=items.filter(i=>(quantities[i.id]??0)>0).map(i=>({inventoryItemId:i.id,quantity:quantities[i.id]}));
  if(!lines.length){setError("Select at least one rental.");return;}
  form.set("rentalItems",JSON.stringify(lines));form.set("requestKey",requestKey);
  start(async()=>{try{const result=await createEmergencyAssistedBooking(slug,form);
   if(result.url)router.push(result.url);else setError(result.error??"Booking could not be created.");
  }catch{setError("Booking could not be created.");}});
 }}>
 <p>Create an unpaid booking for office review. No payment link or customer message will be sent.</p>
 {([["firstName","First name"],["lastName","Last name"],["phone","Phone"],["email","Email (optional)"],["address","Street address"],["city","City"],["zip","Postal code"]] as const).map(([name,label])=>
  <label key={name}>{label}<input name={name} required={name!=="email"} type={name==="email"?"email":name==="phone"?"tel":"text"}/></label>)}
 <label>Rental date<input name="rentalDate" type="date" required/></label>
 <fieldset><legend>Rental items</legend>{items.map(i=><label key={i.id}>{i.name}
  <input type="number" min="0" max={i.allow_quantity?i.stock_quantity:Math.min(1,i.stock_quantity)} value={quantities[i.id]??0}
   onChange={e=>setQuantities(v=>({...v,[i.id]:Number(e.target.value)}))}/></label>)}</fieldset>
 {error&&<p role="alert">{error}</p>}<button disabled={pending}>Create booking for office review</button>
 </form>;
}
