"use client";

import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from "react";
import {publicMoney as money} from "@/lib/publicBookingNumbers";
import type {CheckoutCartPreview} from "@/lib/checkoutCartPreview";
import type {CheckoutOrderSummary} from "@/lib/checkoutOrderSummary";

type Quote={subtotalCents?:number;totalCents:number;depositCents:number;remainingBalanceCents:number;discountCents:number;deliveryFeeCents:number;taxCents:number;displayMode:"inclusive"|"exclusive";orderSummary?:CheckoutOrderSummary};

export function CheckoutOrderPanel({preview,quote,updating,onlinePaymentsReady,canSubmit,needsDetails,submitting,onGuide,onPay}:{
 preview:CheckoutCartPreview;quote:Quote|null;updating:boolean;onlinePaymentsReady:boolean;canSubmit:boolean;needsDetails:boolean;submitting:boolean;onGuide:()=>void;onPay:()=>void;
}){
 const [expanded,setExpanded]=useState(false),[keyboardInset,setKeyboardInset]=useState(0);
 const [lastQuote,setLastQuote]=useState<{key:string;quote:Quote}|null>(null);
 const details=useRef<HTMLDivElement>(null);
 const detailsRequested=useRef(false);
 useEffect(()=>{
  if(quote)setLastQuote({key:preview.key,quote});
 },[quote,preview.key]);
 useEffect(()=>{
  const viewport=window.visualViewport;
  if(!viewport)return;
  const update=(event:Event)=>{
   const active=document.activeElement;
   const editing=window.matchMedia("(max-width: 999px)").matches&&(
    active instanceof HTMLTextAreaElement||active instanceof HTMLSelectElement||
    (active instanceof HTMLInputElement&&["text","email","tel","number","search","url","password"].includes(active.type)));
   const inset=Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop);
   setKeyboardInset(editing&&inset>150?inset:0);
   if(event.type==="resize"&&editing&&inset>150&&active instanceof HTMLElement){
    const bottom=viewport.offsetTop+viewport.height-110;
    const overlap=active.getBoundingClientRect().bottom-bottom;
    if(overlap>0)window.scrollBy({top:overlap,behavior:"auto"});
   }
  };
  viewport.addEventListener("resize",update);
  document.addEventListener("focusin",update);
  document.addEventListener("focusout",update);
  return()=>{viewport.removeEventListener("resize",update);document.removeEventListener("focusin",update);document.removeEventListener("focusout",update);};
 },[]);
 // A previous quote may supply cart lines during a refresh of the same cart.
 // Its financial totals never authorize payment or appear as current totals.
 const previous=lastQuote?.key===preview.key?lastQuote.quote:null;
 const previousLines=!quote&&!preview.complete?previous?.orderSummary?.lines:null;
 const displayed=quote;
 const cartLines=quote?.orderSummary?.lines??previousLines??preview.lines;
 const cartSubtotal=quote?.subtotalCents??(previousLines?previous?.subtotalCents:null)??preview.knownSubtotalCents;
 const discount=quote?.discountCents??preview.discountCents;
 const promoLabel=quote?.orderSummary?.promoCode??preview.promoLabel;
 const mode=displayed?.orderSummary?.paymentMode;
 const due=displayed?displayed.depositCents:null;
 const timing=!displayed?"":displayed.totalCents===0?"No payment is due for this reservation.":
  displayed.remainingBalanceCents===0?"No remaining balance is due.":
  mode?.kind==="invoice_later"||!onlinePaymentsReady?"The business will send an invoice later.":
  "The remaining balance is charged after the rental is completed, according to the rental terms.";
 const action=submitting?(onlinePaymentsReady&&due?'Opening secure checkout…':'Booking…'):updating&&!needsDetails?"Updating pricing…":
  onlinePaymentsReady&&due&&due>0?`Pay ${money(due)} & Reserve Now`:"Reserve Now";
 function focusDetails(){
  details.current?.focus({preventScroll:true});
  details.current?.scrollIntoView({block:"start",behavior:"auto"});
 }
 useLayoutEffect(()=>{
  if(expanded&&detailsRequested.current){detailsRequested.current=false;focusDetails();}
 },[expanded]);
 function showDetails(){
  if(expanded){focusDetails();return;}
  detailsRequested.current=true;
  setExpanded(true);
 }
 return <aside className={`checkout-order-panel${keyboardInset?" keyboard-open":""}${expanded?" details-expanded":""}`}
  style={{"--checkout-keyboard-inset":`${keyboardInset}px`} as CSSProperties} aria-label="Order summary">
  <div className="checkout-order-heading"><h2>Order summary</h2>
   {quote&&<button type="button" className="checkout-order-expand" aria-expanded={expanded} aria-controls="checkout-order-details" onClick={()=>setExpanded(v=>!v)}>{expanded?"Hide details":"Show details"}</button>}
  </div>
  <div id="checkout-order-details" ref={details} tabIndex={-1} className={`checkout-order-details${expanded?" expanded":""}`}>
   {cartLines.map(line=><div className="checkout-order-line" key={line.id}>
    <span>{line.name}{line.quantity>1||!quote||("kind" in line&&["rental","package","accessory","generator"].includes(String(line.kind)))?` × ${line.quantity}`:""}</span>
    <strong>{line.amountCents===null?"Updating price":money(line.amountCents)}</strong>
   </div>)}
   <div className="checkout-cart-totals">
    {cartSubtotal!==null&&cartSubtotal!==undefined&&<div className="checkout-order-line checkout-order-subtotal">
     <span>{quote||preview.complete||previousLines?"Subtotal":"Known subtotal"}</span><strong>{money(cartSubtotal)}</strong></div>}
    {discount>0&&<div className="checkout-order-line"><span>Discount{promoLabel?` · ${promoLabel}`:""}</span><strong>−{money(discount)}</strong></div>}
   </div>
   <div className="checkout-order-breakdown">
    {displayed&&displayed.deliveryFeeCents>0&&<div className="checkout-order-line"><span>Delivery</span><strong>{money(displayed.deliveryFeeCents)}</strong></div>}
    {displayed&&displayed.taxCents>0&&<div className="checkout-order-line"><span>{displayed.displayMode==="inclusive"?"Included sales tax":"Sales tax"}</span><strong>{money(displayed.taxCents)}</strong></div>}
   </div>
   {!quote&&<p className="checkout-order-placeholder">{updating?"Updating pricing…":"Delivery and taxes calculated as you complete your details."}</p>}
  </div>
  {displayed&&<div className="checkout-order-totals" aria-live="polite">
   <div className="checkout-order-line"><span>Total booking amount</span><strong>{money(displayed.totalCents)}</strong></div>
   <div className="checkout-order-line"><span>Remaining balance</span><strong>{money(displayed.remainingBalanceCents)}</strong></div>
   {timing&&<p>{timing}</p>}
  </div>}
  <div className="checkout-submit-bar">
   {updating&&<span className="checkout-updating" role="status">Updating pricing…</span>}
   <div className="checkout-due" aria-live="polite">
    <span>{due!==null?"Due today":preview.complete?"Cart subtotal":"Known subtotal"}</span>
    <strong>{due!==null?money(due):cartSubtotal!==null&&cartSubtotal!==undefined?money(cartSubtotal):"—"}</strong>
   </div>
   <button type="button" className="button checkout-primary" disabled={submitting||updating||(!needsDetails&&!canSubmit)}
    onClick={needsDetails?onGuide:onPay}>{action}</button>
   <button type="button" className="checkout-mobile-details text-button" onClick={showDetails}>Order details</button>
  </div>
 </aside>;
}
