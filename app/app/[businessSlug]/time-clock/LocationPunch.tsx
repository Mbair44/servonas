"use client";
import {useState} from "react";

export function LocationPunch({action,label}:{action:(form:FormData)=>Promise<void>;label:string}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const [requestId]=useState(()=>crypto.randomUUID());
 function submit(event:React.FormEvent<HTMLFormElement>) {
   event.preventDefault();
   if(busy)return;
   const form=event.currentTarget,field=form.elements.namedItem("location") as HTMLInputElement;
   if(!navigator.geolocation){setError("Location is unavailable in this browser.");return;}
   setBusy(true);setError("");
   navigator.geolocation.getCurrentPosition(position=>{
     field.value=JSON.stringify({latitude:position.coords.latitude,longitude:position.coords.longitude,
       accuracy:position.coords.accuracy,timestamp:new Date(position.timestamp).toISOString()});
     form.requestSubmit();
   },()=>{setBusy(false);setError("Location is unavailable. Check browser permissions and try again.");},
   {enableHighAccuracy:true,timeout:20000,maximumAge:0});
 }
 return <form action={action} onSubmit={event=>{
   const field=event.currentTarget.elements.namedItem("location") as HTMLInputElement;
   if(field.value){setBusy(true);return;}
   submit(event);
 }}>
   <input type="hidden" name="requestId" value={requestId}/>
   <input type="hidden" name="location"/>
   <button className="sv-button" disabled={busy}>{busy?"Getting location…":label}</button>
   {error&&<p role="alert">{error}</p>}
 </form>;
}
