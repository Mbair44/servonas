"use client";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
export function AccessRefresh({businessId}:{businessId:string}){
 const router=useRouter();
 useEffect(()=>{
  let prior:string|undefined,active=true,busy=false;
  const check=async()=>{
   if(document.visibilityState!=="visible"||busy)return;
   busy=true;
   try{
    const response=await fetch("/api/workspace-access/"+encodeURIComponent(businessId),{cache:"no-store"});
    if(!response.ok){if(response.status===401||response.status===403)router.refresh();return;}
    const next=JSON.stringify(await response.json());
    if(active&&prior!==undefined&&prior!==next)router.refresh();
    prior=next;
   }catch{/* Retry on the next focus or interval. */}finally{busy=false;}
  };
  void check();const timer=window.setInterval(check,60000);
  window.addEventListener("focus",check);document.addEventListener("visibilitychange",check);
  return()=>{active=false;window.clearInterval(timer);window.removeEventListener("focus",check);document.removeEventListener("visibilitychange",check);};
 },[businessId,router]);
 return null;
}
