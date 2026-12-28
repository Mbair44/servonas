"use client";

import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {usePathname,useRouter} from "next/navigation";
import {canRenderFinancialRoute,type FinancialAccessDecision} from "@/lib/financial/accessBoundaryPolicy";

// Recheck the server decision on navigation and when a suspended tab resumes.
// Cached route content stays hidden after a downgrade until the server refreshes it.
const FinancialAccessContext=createContext<boolean|null>(null);
export const useWorkspaceFinancialAccess=()=>useContext(FinancialAccessContext);
export function FinancialAccessBoundary({slug,serverFinancial,children}:{
 slug:string;serverFinancial:boolean;children:ReactNode;
}){
 const pathname=usePathname(),router=useRouter();
 const [decision,setDecision]=useState<FinancialAccessDecision|null>({slug,path:pathname,allowed:serverFinancial});
 const refreshRequested=useRef(false);
 useEffect(()=>{
  let live=true,sequence=0;
  const check=async()=>{
   const request=++sequence;
   let allowed=false;
   try{
    const response=await fetch(`/api/workspace/${encodeURIComponent(slug)}/financial-access`,{
     cache:"no-store",credentials:"same-origin",headers:{"Cache-Control":"no-cache"}
    });
    allowed=response.ok&&(await response.json())?.allowed===true;
   }catch{/* Fail closed when permission cannot be verified. */}
   if(!live||request!==sequence)return;
   setDecision({slug,path:pathname,allowed});
   if(allowed!==serverFinancial&&!refreshRequested.current){
    refreshRequested.current=true;
    router.refresh();
   }else if(allowed===serverFinancial)refreshRequested.current=false;
  };
  void check();
  const onFocus=()=>{setDecision(null);void check();};
  const onVisible=()=>{if(document.visibilityState==="visible")onFocus();};
  const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void check();},5000);
  window.addEventListener("focus",onFocus);
  window.addEventListener("pageshow",onFocus);
  document.addEventListener("visibilitychange",onVisible);
  return()=>{live=false;window.clearInterval(timer);window.removeEventListener("focus",onFocus);
   window.removeEventListener("pageshow",onFocus);document.removeEventListener("visibilitychange",onVisible);};
 },[slug,pathname,serverFinancial,router]);
 if(!canRenderFinancialRoute(serverFinancial,decision,slug,pathname)){
  return <div role="status">Refreshing workspace permissions. <button type="button" onClick={()=>router.refresh()}>Refresh</button></div>;
 }
 return <FinancialAccessContext.Provider value={serverFinancial}>{children}</FinancialAccessContext.Provider>;
}
