"use client";
import {useEffect,useState} from "react";
import {publicMoney} from "@/lib/publicBookingNumbers";

type Line={name:string;quantity:number;amountCents:number};
const key=(slug:string,offer?:string)=>`servonas.checkout-preview.v1.${slug}.${offer??"standard"}`;

// Display-only handoff. Checkout never uses these amounts for payment.
export function saveCheckoutLoadingPreview(slug:string,offer:string|undefined,lines:Line[]){
 try{sessionStorage.setItem(key(slug,offer),JSON.stringify({at:Date.now(),lines:lines.slice(0,100)}));}catch{}
}

export function CheckoutLoadingShell({slug,offer}:{slug:string;offer?:string}){
 const [lines,setLines]=useState<Line[]>([]);
 useEffect(()=>{
  try{
   const item=sessionStorage.getItem(key(slug,offer));sessionStorage.removeItem(key(slug,offer));
   if(!item)return;
   const parsed=JSON.parse(item);
   if(typeof parsed.at!=="number"||Date.now()-parsed.at>120000||!Array.isArray(parsed.lines))return;
   setLines(parsed.lines.filter((line:Line)=>typeof line.name==="string"&&line.name.length<=200&&
    Number.isSafeInteger(line.quantity)&&line.quantity>0&&Number.isSafeInteger(line.amountCents)&&line.amountCents>=0).slice(0,100));
  }catch{}
 },[slug,offer]);
 return <section className="rental-checkout-screen" aria-busy="true">
  <h1>Complete your reservation</h1>
  {lines.length>0&&<section aria-label="Your booking">
   <h2>Your booking</h2>
   {lines.map((line,index)=><p key={index}>{line.quantity} × {line.name} · {publicMoney(line.amountCents)}</p>)}
   <strong>Cart subtotal {publicMoney(lines.reduce((sum,line)=>sum+line.amountCents,0))}</strong>
  </section>}
  <p className="checkout-notice info" role="status">Preparing booking details. Delivery and taxes will be confirmed at checkout.</p>
 </section>;
}
