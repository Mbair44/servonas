import React from "react";
export type CheckoutStage = "rentals" | "details" | "payment" | "confirmed";

export function paymentReturnStage(paymentVerified:boolean,bookingConfirmed:boolean):CheckoutStage{
 return paymentVerified&&bookingConfirmed?"confirmed":"payment";
}

const stages: {id: CheckoutStage; label: string}[] = [
 {id:"rentals",label:"Select rentals"},
 {id:"details",label:"Booking details"},
 {id:"payment",label:"Payment"},
 {id:"confirmed",label:"Confirmed"},
];

export function CheckoutProgress({stage}:{stage:CheckoutStage}){
 const current=stages.findIndex(step=>step.id===stage);
 return <nav className="checkout-progress" aria-label="Booking progress">
  <ol>{stages.map((step,index)=><li key={step.id} aria-current={index===current?"step":undefined}
   className={index<current?"complete":undefined}>
   <span className="checkout-progress-number" aria-hidden="true">{index<current?"✓":index+1}</span>
   <span>{step.label}</span>
   {index<current&&<span className="sr-only"> (completed)</span>}
  </li>)}</ol>
 </nav>;
}

export function CheckoutBrand({name,logo}:{name:string|null|undefined;logo:string|null|undefined}){
 return <div className="checkout-brand">
  {logo?<img src={logo} alt="" />:<span className="checkout-brand-mark" aria-hidden="true">{name?.slice(0,1)??"B"}</span>}
  <span>{name??"Rental business"}</span>
 </div>;
}
