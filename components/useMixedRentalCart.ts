"use client";
import {useEffect,useRef,useState,type Dispatch,type SetStateAction} from "react";
import {cartSelections,isMixedRentalCartPreview,type MixedRentalCartPreview} from "@/lib/mixedRentalCart";
import {isCustomerRelevantPriceChange} from "@/lib/mixedRentalPriceChange";

type Quantities=Record<string,number>;
type Cart={rentals:Quantities;packages:Quantities;addons:Quantities};

export function useMixedRentalCart({slug,start,end,rentals,addons,promoCode,offer,packages,setPackages,hydrated,refreshVersion}:{
 slug:string;start:string;end:string;rentals:Quantities;addons:Quantities;promoCode:string;offer?:string;packages:Quantities;setPackages:Dispatch<SetStateAction<Quantities>>;hydrated:boolean;refreshVersion:number
}){
 const [quote,setQuote]=useState<{key:string;value:MixedRentalCartPreview}>(),[failure,setFailure]=useState<{key:string;message:string}>();
 const [changeError,setChangeError]=useState(""),[changing,setChanging]=useState(false);
 const [priceNotice,setPriceNotice]=useState("");
 const previousQuote=useRef<{selection:string;context:string;stage:"cart_estimate";totalCents:number}|null>(null);
 const lock=useRef(false),latest=useRef("");
 const hasPackages=Object.values(packages).some(quantity=>quantity>0);
 const bodyFor=(cart:Cart)=>JSON.stringify({start,end,promoCode,offer,selections:cartSelections(cart.rentals,cart.packages,cart.addons)});
 const key=bodyFor({rentals,packages,addons});
 latest.current=JSON.stringify([key,refreshVersion]);
 const fetchQuote=async(body:string,signal?:AbortSignal)=>{
  const response=await fetch(`/api/public-booking/${encodeURIComponent(slug)}/mixed-cart`,{method:"POST",headers:{"content-type":"application/json"},body,signal});
  const payload:unknown=await response.json();
  if(!response.ok)throw Error(payload&&typeof payload==="object"&&!Array.isArray(payload)&&"error" in payload&&typeof payload.error==="string"?payload.error:"The cart could not be checked.");
  if(!isMixedRentalCartPreview(payload))throw Error("The cart response could not be verified.");
  return payload;
 };
 useEffect(()=>{
  setQuote(undefined);
  setChangeError("");
  setPriceNotice("");
  if(!hasPackages||!start||!end)return;
  const controller=new AbortController();
  setFailure(undefined);
  void fetchQuote(key,controller.signal).then(value=>{
   if(controller.signal.aborted)return;
   const selection=JSON.stringify(cartSelections(rentals,packages,addons).map(line=>[line.kind,line.id,line.quantity]));
   const context=JSON.stringify({start,end,promoCode,offer:offer??null});
   const nextSnapshot={selection,context,stage:"cart_estimate" as const,totalCents:value.totalCents};
   if(isCustomerRelevantPriceChange(previousQuote.current,nextSnapshot))
    setPriceNotice("Cart prices changed. Review the updated amounts for these dates.");
   else setPriceNotice("");
   previousQuote.current=nextSnapshot;
   setQuote({key,value});
  }).catch(error=>{
   if(!controller.signal.aborted)setFailure({key,message:error instanceof Error?error.message:"The cart could not be checked."});
  });
  return ()=>controller.abort();
 // The key contains the full period, selection, and promotion.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key,slug,refreshVersion]);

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
