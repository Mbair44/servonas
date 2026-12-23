"use client";
import {useMemo,useState} from "react";
import {CardElement,Elements,useElements,useStripe} from "@stripe/react-stripe-js";
import {loadStripe} from "@stripe/stripe-js";
type Setup={clientSecret:string;connectedAccount:string;publishableKey:string;saved:boolean};
async function call(token:string,requestId:string,body:Record<string,unknown>){
 const response=await fetch(`/api/manage-booking/${encodeURIComponent(token)}/payment-authorization`,{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({requestId,...body})});
 const result=await response.json();if(!response.ok)throw new Error(result.error??"Authorization unavailable.");return result;
}
function AuthorizationForm({token,requestId,setup,onDone}:{token:string;requestId:string;setup:Setup;onDone:()=>void}){
 const stripe=useStripe(),elements=useElements();
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 async function authorize(){
  if(!stripe||!elements||busy)return;
  setBusy(true);setError("");
  try{
   const result=setup.saved?await stripe.confirmCardSetup(setup.clientSecret):
    await stripe.confirmCardSetup(setup.clientSecret,{payment_method:{card:elements.getElement(CardElement)!}});
   if(result.error||!result.setupIntent)throw new Error(result.error?.message??"Card verification failed.");
   await call(token,requestId,{action:"confirm",setupIntentId:result.setupIntent.id});onDone();
  }catch(e){setError(e instanceof Error?e.message:"Authorization failed.");}
  finally{setBusy(false);}
 }
 return <div>{!setup.saved&&<><p>Enter a card securely with Stripe. No charge is made now.</p><CardElement/></>}
  <button className="button" type="button" disabled={!stripe||busy} onClick={authorize}>{busy?"Verifying…":"Authorize Automatic Payment"}</button>
  {error&&<p role="alert">{error}</p>}</div>;
}
export function CustomerPaymentAuthorization({token,requestId,amount,date,card}:{token:string;requestId:string;amount:number;date:string;card:{brand:string;last4:string}|null}){
 const [setup,setSetup]=useState<Setup|null>(null),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[error,setError]=useState("");
 const stripePromise=useMemo(()=>setup?loadStripe(setup.publishableKey,{stripeAccount:setup.connectedAccount}):null,[setup]);
 async function open(replace=false){
  setBusy(true);setError("");
  try{
   const data:Setup=await call(token,requestId,{action:"setup",replace});
   if(data.saved){
    const stripe=await loadStripe(data.publishableKey,{stripeAccount:data.connectedAccount});
    if(!stripe)throw new Error("Stripe is unavailable.");
    const result=await stripe.confirmCardSetup(data.clientSecret);
    if(result.error||!result.setupIntent)throw new Error(result.error?.message??"Card verification failed.");
    await call(token,requestId,{action:"confirm",setupIntentId:result.setupIntent.id});setDone(true);
   }else setSetup(data);
  }catch(e){setError(e instanceof Error?e.message:"Unable to open Stripe.");}finally{setBusy(false);}
 }
 const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(amount/100);
 return <section className="manage-booking-card">
  <h2>Automatic payment authorization</h2>
  {done?<p role="status">Automatic payment authorized. No charge was made today.</p>:<>
   <p>Authorize one automatic payment of <strong>{money}</strong> on or after <strong>{date}</strong>, once the rental job is completed. If the balance changes, we will request fresh authorization.</p>
   <p>{card?`${card.brand} •••• ${card.last4}`:"A card must be securely saved and verified first."}</p>
   <p>By authorizing, you consent to this business charging the displayed amount to the verified card for this booking under these terms.</p>
   {!setup&&<button className="button" disabled={busy} onClick={()=>void open()}>{busy?"Opening…":card?"Authorize Automatic Payment":"Continue to secure card entry"}</button>}
   {!setup&&card&&<button type="button" disabled={busy} onClick={()=>void open(true)}>Use a different card</button>}
   {setup&&stripePromise&&<Elements stripe={stripePromise}><AuthorizationForm token={token} requestId={requestId} setup={setup} onDone={()=>setDone(true)}/></Elements>}
   {error&&<p role="alert">{error}</p>}
  </>}
 </section>;
}
