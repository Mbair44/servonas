"use client";
import {useEffect,useRef,useState} from "react";
import {bookingAuthorizationStatus,chooseBookingCollection} from "@/lib/bookingManage/paymentAuthorizationActions";
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);

export function BookingPaymentAuthorizationControls({slug,bookingId,afterAmendment=false,actionsEnabled=true}:{slug:string;bookingId:string;afterAmendment?:boolean;actionsEnabled?:boolean}){
 const [state,setState]=useState<Awaited<ReturnType<typeof bookingAuthorizationStatus>>>(null);
 const [choice,setChoice]=useState<"automatic"|"immediate"|"defer">("automatic");
 const [open,setOpen]=useState(afterAmendment),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[finished,setFinished]=useState(false);
 const key=useRef("");
 useEffect(()=>{let active=true;bookingAuthorizationStatus(slug,bookingId).then(s=>{if(active)setState(s);});return()=>{active=false;};},[slug,bookingId,notice]);
 async function submit(){
  if(busy)return;
  setBusy(true);setNotice("");if(!key.current)key.current=crypto.randomUUID();
  const result=await chooseBookingCollection(slug,bookingId,choice,key.current);
  setNotice(result.message);setFinished(result.ok);setBusy(false);
  // A new request requires an explicit new action after the result is shown.
 }
 if(!state&&!afterAmendment)return <p role="status">Payment authorization status is temporarily unavailable.</p>;
 return <section className="workspace-panel" aria-label="Booking payment authorization">
  <h3>Payment authorization</h3>
  {state&&<p>{state.status}{state.date&&` · ${money(state.amount)} on or after ${new Date(state.date).toLocaleString()}`}</p>}
  {state?.deliveryStatus&&<p>{state.deliveryStatus}</p>}
  {!!state?.history.length&&<details><summary>Authorization requests</summary>{state.history.map((h,index)=><p key={index}>
   {h.status} · Requested {new Date(h.requestedAt).toLocaleString()} · {money(h.amountCents)}
   {h.expiresAt&&` · Expires ${new Date(h.expiresAt).toLocaleString()}`}
   {h.authorizedAt&&` · Authorized ${new Date(h.authorizedAt).toLocaleString()}`}
   {h.chargeAt&&` · Collection ${new Date(h.chargeAt).toLocaleString()}`}
  </p>)}</details>}
  {!!state?.events.length&&<details><summary>Authorization history</summary>{state.events.map(e=><p key={e.id}>
   {({payment_authorization_requested:"Authorization requested",payment_authorization_accepted:"Customer authorized payment",payment_collection_deferred:"Collection deferred"} as Record<string,string>)[e.change_type]} · {new Date(e.created_at).toLocaleString()}</p>)}</details>}
  {actionsEnabled&& !["Paid in full","No payment required","Financial review required"].includes(state?.status??"")&&(!open?<button className="sv-button sv-secondary" onClick={()=>{key.current="";setNotice("");setFinished(false);setChoice("automatic");setOpen(true);}}>Request or resend authorization</button>:
   <div><p>Choose how to collect the remaining balance.</p>
    {([["automatic","Request automatic payment authorization"],["immediate","Request immediate payment"],["defer","Defer collection"]] as const).map(([v,label])=>
     <label key={v} style={{display:"flex",alignItems:"center",gap:"0.5rem",margin:"0.5rem 0"}}><input type="radio" style={{width:"auto",flex:"0 0 auto",margin:0}} name={afterAmendment?"amendment-collection":"booking-collection"} checked={choice===v} disabled={busy||finished||!!key.current} onChange={()=>setChoice(v)}/> {label}</label>)}
    <button className="sv-button" disabled={busy||finished} onClick={submit}>{busy?"Working…":choice==="defer"?"Confirm deferral":choice==="immediate"?"Send payment link":"Send authorization request"}</button>
    {!afterAmendment&&<button className="sv-button sv-secondary" disabled={busy} onClick={()=>{setOpen(false);key.current="";}}>Close</button>}
   </div>)}
  {notice&&<p role="status">{notice}</p>}
 </section>;
}
