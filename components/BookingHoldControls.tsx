"use client";
import {useState,useTransition} from "react";
import {extendBookingHold,resolveBookingDeposit} from "@/app/app/[businessSlug]/jobs/[jobId]/manageBookingActions";

export function BookingHoldControls({slug,jobId,timeZone,initialExpiry,expired}:{slug:string;jobId:string;timeZone:string;initialExpiry:string;expired:boolean}){
 const [expiry,setExpiry]=useState(initialExpiry),[notice,setNotice]=useState("");
 const [pending,start]=useTransition();
 function run(action:()=>Promise<{error?:string;ok?:boolean}>,success:string){
  start(async()=>{try{const result=await action();setNotice(result.error||success);}catch{setNotice("Unable to complete this action. Please retry.");}});
 }
 return <div className="manage-booking-controls">
  <label>Hold expires ({timeZone})<input type="datetime-local" value={expiry} onChange={e=>setExpiry(e.target.value)} disabled={pending}/></label>
  <button type="button" className="sv-button" disabled={pending||!expiry} onClick={()=>run(()=>extendBookingHold(slug,jobId,expiry),"Hold updated. Existing manage booking links are preserved.")}>
   {expired?"Revive with selected expiry":"Extend hold"}
  </button>
  {!expired&&<button type="button" className="sv-button sv-secondary" disabled={pending} onClick={()=>run(()=>resolveBookingDeposit(slug,jobId),"Previous checkout safely retired. The customer can open the existing link to pay.")}>Resolve previous checkout</button>}
  {notice&&<p role="status">{notice}</p>}
 </div>;
}
