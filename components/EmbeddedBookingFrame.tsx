"use client";

import {useEffect,useRef,useState} from "react";

export function EmbeddedBookingFrame({src,title}:{src:string;title:string}){
 const frame=useRef<HTMLIFrameElement>(null),[height,setHeight]=useState(900);
 useEffect(()=>{
  const message=(event:MessageEvent)=>{if(event.source!==frame.current?.contentWindow)return;if(event.data?.type==="servonas:booking-confirmed"){frame.current?.scrollIntoView({behavior:"smooth",block:"start"});return;}if(event.data?.type==="servonas:open-booking-page"){const nextUrl=typeof event.data.url==="string"?event.data.url:"";if(nextUrl)window.location.assign(nextUrl);return;}if(event.data?.type!=="servonas:booking-height")return;const next=Number(event.data.height);if(Number.isFinite(next)&&next>=400&&next<=50000)setHeight(Math.ceil(next));};
  const click=(event:MouseEvent)=>{const anchor=(event.target as HTMLElement|null)?.closest<HTMLAnchorElement>('a[href="#book-online"]');if(!anchor)return;event.preventDefault();const inventoryItemId=anchor.dataset.rentalItemId;frame.current?.scrollIntoView({behavior:"smooth",block:"start"});window.setTimeout(()=>frame.current?.contentWindow?.postMessage({type:"servonas:focus-calendar",inventoryItemId},"*"),450);};
  window.addEventListener("message",message);document.addEventListener("click",click);
  return()=>{window.removeEventListener("message",message);document.removeEventListener("click",click)};
 },[]);
 useEffect(()=>{
  let animation=0,last=-1;
  const send=()=>{
   animation=0;
   const element=frame.current;if(!element)return;
   const rect=element.getBoundingClientRect();
   const header=document.querySelector<HTMLElement>(".business-site-header, .sv-header");
   const headerRect=header?.getBoundingClientRect();
   const headerBottom=headerRect&&headerRect.top<=1&&headerRect.bottom>0?headerRect.bottom:0;
   const offset=Math.min(50000,Math.max(0,Math.round(headerBottom-rect.top)));
   if(offset===last)return;last=offset;
   element.contentWindow?.postMessage({type:"servonas:booking-viewport",offset},new URL(src,window.location.href).origin);
  };
  const schedule=()=>{if(!animation)animation=requestAnimationFrame(send);};
  const loaded=()=>{last=-1;schedule();};
  const element=frame.current;element?.addEventListener("load",loaded);
  window.addEventListener("scroll",schedule,{passive:true});window.addEventListener("resize",schedule);
  schedule();
  return()=>{cancelAnimationFrame(animation);element?.removeEventListener("load",loaded);window.removeEventListener("scroll",schedule);window.removeEventListener("resize",schedule);};
 },[src]);
 return <iframe ref={frame} src={src} title={title} loading="lazy" scrolling="no" style={{height}}/>;
}
