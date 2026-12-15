"use client";

import {useCallback,useRef} from "react";

type CheckoutDestination="catalog"|"checkout";

/** Position a committed checkout element below any visible sticky public header. */
export function positionCheckoutElement(element:HTMLElement,focus=true){
 const header=document.querySelector<HTMLElement>(".sv-header, .business-site-header, .mechanical-bull-nav");
 const rect=header?.getBoundingClientRect();
 const offset=rect&&rect.top<=1&&rect.bottom>0?rect.bottom:0;
 element.style.scrollMarginTop=`${Math.ceil(offset)+12}px`;
 if(focus)element.focus({preventScroll:true});
 // Immediate positioning also respects reduced-motion preferences.
 element.scrollIntoView({behavior:"instant",block:"start",inline:"nearest"});
}

/** A request is consumed when its destination actually mounts, including after hydration. */
export function useCheckoutNavigation(){
 const pending=useRef<CheckoutDestination|null>(null);
 const frame=useRef<number|null>(null);
 const request=useCallback((destination:CheckoutDestination)=>{
  if(frame.current!==null)cancelAnimationFrame(frame.current);
  pending.current=destination;
 },[]);
 const attach=useCallback((destination:CheckoutDestination,node:HTMLElement|null)=>{
  if(!node){
   if(frame.current!==null)cancelAnimationFrame(frame.current);
   frame.current=null;
   return;
  }
  if(pending.current===destination){
   // Wait for the committed layout and browser focus restoration.
   frame.current=requestAnimationFrame(()=>{
    frame.current=null;
    if(node.isConnected&&pending.current===destination){
     pending.current=null;
     positionCheckoutElement(node);
    }
   });
  }
 },[]);
 const catalogRef=useCallback((node:HTMLHeadingElement|null)=>attach("catalog",node),[attach]);
 const checkoutRef=useCallback((node:HTMLHeadingElement|null)=>attach("checkout",node),[attach]);
 return {request,catalogRef,checkoutRef};
}

export function positionFirstInvalidCheckoutField(form:HTMLFormElement,target:EventTarget|null){
 const first=form.querySelector<HTMLElement>("input:invalid, select:invalid, textarea:invalid");
 if(first&&first===target)positionCheckoutElement(first,false);
}
