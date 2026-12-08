"use client";
import {useEffect,useRef,useState} from "react";
import {cartSelections,type MixedRentalCartPreview} from "@/lib/mixedRentalCart";

type Quantities=Record<string,number>;
type Cart={rentals:Quantities;packages:Quantities;addons:Quantities};

export function useMixedRentalCart({slug,start,end,rentals,addons,promoCode,offer,setupProductIds}:{
 slug:string;start:string;end:string;rentals:Quantities;addons:Quantities;promoCode:string;offer?:string;setupProductIds?:string[]
}){
 const [packages,setPackages]=useState<Quantities>({}),[hydrated,setHydrated]=useState(false);
 const [quote,setQuote]=useState<{key:string;value:MixedRentalCartPreview}>(),[failure,setFailure]=useState<{key:string;message:string}>();
 const [changeError,setChangeError]=useState(""),[changing,setChanging]=useState(false);
 const [priceNotice,setPriceNotice]=useState("");
 const previousPrices=useRef<Map<string,number>>(new Map());
 const lock=useRef(false),latest=useRef("");
 const storageKey=`servonas.rental-booking-packages.${slug}`;
 const hasPackages=Object.values(packages).some(quantity=>quantity>0);
 const bodyFor=(cart:Cart)=>JSON.stringify({start,end,promoCode,offer,selections:cartSelections(cart.rentals,cart.packages,cart.addons),...(setupProductIds?.length?{setupSelected:true,setupProductIds}:{} )});
 const key=bodyFor({rentals,packages,addons});
 latest.current=key;
 const fetchQuote=async(body:string,signal?:AbortSignal)=>{
  const response=await fetch(`/api/public-booking/${encodeURIComponent(slug)}/mixed-cart`,{method:"POST",headers:{"content-type":"application/json"},body,signal});
  const payload=await response.json();
  if(!response.ok)throw Error(payload.error??"The cart could not be checked.");
  return payload as MixedRentalCartPreview;
 };
 useEffect(()=>{
  try{
   const stored:unknown=JSON.parse(localStorage.getItem(storageKey)??"{}");
   setPackages(stored&&typeof stored==="object"?Object.fromEntries(Object.entries(stored).slice(0,50).filter(([id,quantity])=>
    /^[\da-f-]{36}$/i.test(id)&&Number.isInteger(quantity)&&quantity>0&&quantity<=10000)): {});
  }catch{setPackages({});}
  setHydrated(true);
 },[storageKey]);
 useEffect(()=>{if(hydrated)try{localStorage.setItem(storageKey,JSON.stringify(packages));}catch{/* Cart remains available in memory. */}},[hydrated,storageKey,packages]);
 useEffect(()=>{
  setChangeError("");
  if(!hasPackages||!start||!end)return;
  const controller=new AbortController();
  setFailure(undefined);
  void fetchQuote(key,controller.signal).then(value=>{
   if(controller.signal.aborted)return;
   const next=new Map(value.lines.map(line=>[`${line.kind}:${line.id}`,line.unitPriceCents]));
   if([...next].some(([id,price])=>previousPrices.current.has(id)&&previousPrices.current.get(id)!==price))
    setPriceNotice("Cart prices changed. Review the updated amounts for these dates.");
   previousPrices.current=next;
   setQuote({key,value});
  }).catch(error=>{
   if(!controller.signal.aborted)setFailure({key,message:error instanceof Error?error.message:"The cart could not be checked."});
  });
  return ()=>controller.abort();
 // The key contains the full period, selection, and promotion.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key,slug,setupProductIds]);

 async function checkIncrease(proposed:Partial<Cart>,commit:()=>void){
  if(lock.current)return;
  if(!start||!end){setChangeError("Choose a rental date before adding to your cart.");return;}
  const current=latest.current;
  const next=bodyFor({rentals,packages,addons,...proposed});
  lock.current=true;
  setChanging(true);
  setChangeError("");
  try{
   const value=await fetchQuote(next);
   if(latest.current!==current)return;
   if(!value.available){setChangeError(value.issues.join(" ")||"That quantity is unavailable.");return;}
   setQuote({key:next,value});
   commit();
  }catch(error){
   if(latest.current===current)setChangeError(error instanceof Error?error.message:"That quantity could not be checked.");
  }finally{lock.current=false;setChanging(false);}
 }
 function setPackageQuantity(id:string,quantity:number){
  if(!Number.isInteger(quantity)||quantity<0||quantity>10000)return;
  const next={...packages};
  if(quantity)next[id]=quantity;
  else delete next[id];
  if(quantity<=(packages[id]??0))setPackages(next);
  else void checkIncrease({packages:next},()=>setPackages(next));
 }
 const error=failure?.key===key?failure.message:"";
 const currentQuote=hasPackages&&start&&end&&!error&&quote?.key===key?quote.value:undefined;
 return {packages,hasPackages,hydrated,setPackageQuantity,checkIncrease,changing,changeError,error,quote:currentQuote,priceNotice,
  loading:hasPackages&&Boolean(start&&end)&&!currentQuote&&!error};
}
