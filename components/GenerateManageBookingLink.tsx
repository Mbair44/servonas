"use client";
import {useRef,useState,useTransition} from "react";
import {manageBookingLink} from "@/app/app/[businessSlug]/jobs/[jobId]/manageBookingActions";

export function GenerateManageBookingLink({slug,jobId}:{slug:string;jobId:string}){
 const [pending,start]=useTransition(),[url,setUrl]=useState(""),[notice,setNotice]=useState("");
 const busy=useRef(false);
 const generate=(rotate=false)=>start(async()=>{
  if(busy.current)return;
  busy.current=true;
  try{
   const result=await manageBookingLink(slug,jobId,rotate?"regenerate":"generate");
   if(!("url" in result)||!result.url)throw new Error("Could not generate link.");
   setUrl(result.url);setNotice("Secure link generated.");
  }catch(error){setNotice(error instanceof Error?error.message:"Could not generate link.");}
  finally{busy.current=false;}
 });
 return <div className="manage-booking-controls">
  {!url?<button type="button" className="sv-button sv-secondary" disabled={pending} onClick={()=>generate()}>Generate Manage Booking Link</button>:<>
   <label>Manage Booking Link<input readOnly value={url} onFocus={event=>event.target.select()}/></label>
   <button type="button" className="sv-button sv-secondary" onClick={async()=>{try{await navigator.clipboard.writeText(url);setNotice("Link copied.");}catch{setNotice("Select and copy the link above.");}}}>Copy link</button>
   <a href={url} target="_blank" rel="noreferrer">Open link</a>
   <button type="button" className="text-button" disabled={pending} onClick={()=>{if(window.confirm("Replace this link and disable all previous booking links?"))generate(true);}}>Rotate link</button>
   <button type="button" className="text-button" disabled={pending} onClick={()=>{if(window.confirm("Disable all links for this booking?"))start(async()=>{try{await manageBookingLink(slug,jobId,"revoke");setUrl("");setNotice("Booking links disabled.");}catch{setNotice("Could not disable links.");}});}}>Revoke links</button>
  </>}
  {notice&&<p role="status">{notice}</p>}
 </div>;
}
