"use client";
import {useState,useTransition} from "react";
import {reviveExpiredBooking} from "@/app/app/[businessSlug]/jobs/[jobId]/manageBookingActions";

export function ReviveBookingControl({slug,jobId}:{slug:string;jobId:string}){
 const [pending,start]=useTransition();
 const [notice,setNotice]=useState("");
 return <div className="manage-booking-controls">
  <p>Reopen this unpaid booking for 24 hours using the customer’s existing manage booking link. Availability will be checked.</p>
  <button type="button" className="sv-button" disabled={pending} onClick={()=>start(async()=>{
   try{const result=await reviveExpiredBooking(slug,jobId);setNotice(result.error||"Booking revived. The existing customer link is active for 24 hours.");}
   catch{setNotice("Unable to revive the booking. Refresh and try again.");}
  })}>{pending?"Checking availability…":"Revive booking"}</button>
  {notice&&<p role="status">{notice}</p>}
 </div>;
}
