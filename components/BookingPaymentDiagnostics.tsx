"use client";
import {useState} from "react";
export function BookingPaymentDiagnostics({slug,bookingId}:{slug:string;bookingId:string}){
 const [result,setResult]=useState<{status:string|null;paymentStatus:string;expiresAt:string|null;amount:number|null;currency:string|null;paymentIntentStatus:string|null;checkoutUrl:string|null;advice:string}|null>(null);
 const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 async function inspect(){
  setBusy(true);setResult(null);setMessage("");
  try{
   const r=await fetch("/api/admin/booking-payment-diagnostics",{method:"POST",cache:"no-store",
    headers:{"Content-Type":"application/json"},body:JSON.stringify({businessSlug:slug,bookingId})});
   const data=await r.json();
   if(!r.ok)throw Error(data.error??"Diagnostics unavailable");
   setResult(data.diagnostic);
  }catch(e){setMessage(e instanceof Error?e.message:"Diagnostics unavailable");}
  finally{setBusy(false);}
 }
 return <section className="workspace-panel"><h2>Payment diagnostics</h2>
  <button disabled={busy} className="sv-button sv-secondary" onClick={inspect}>Inspect existing checkout</button>
  {result&&<><p>Session {result.status} · Payment {result.paymentStatus}</p>
   <p>{result.amount==null?"Amount unavailable":(result.amount/100).toFixed(2)} {result.currency} · Expires {result.expiresAt??"Unknown"}</p>
   <p>Payment intent {result.paymentIntentStatus??"None"}</p>
   <p>{result.advice}</p>
   {result.checkoutUrl?<button onClick={async()=>{try{await navigator.clipboard.writeText(result.checkoutUrl!);setMessage("Link copied.");}catch{setMessage("Clipboard unavailable.");}}}>Copy existing link</button>:<p>No verified link available.</p>}</>}
  {message&&<p role="status">{message}</p>}
 </section>;
}
