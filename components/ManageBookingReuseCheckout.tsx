"use client";
import {useState} from "react";

export function ManageBookingReuseCheckout({token,amount}:{token:string;amount:number}){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 async function open(){
  if(busy)return;
  setBusy(true);setError("");
  try{
   const response=await fetch(`/api/manage-booking/${encodeURIComponent(token)}/reuse-checkout`,{method:"POST",cache:"no-store"});
   const data=await response.json();
   if(!response.ok||typeof data.checkoutUrl!=="string")throw Error(data.error??"Please contact the rental business.");
   window.location.assign(data.checkoutUrl);
  }catch(e){setError(e instanceof Error?e.message:"Please contact the rental business.");setBusy(false);}
 }
 return <div><button type="button" className="button" disabled={busy} onClick={open}>
  {busy?"Opening secure payment…":`Pay ${new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(amount/100)} now`}
 </button>{error&&<p role="alert" className="form-error">{error}</p>}</div>;
}
