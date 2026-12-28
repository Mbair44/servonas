"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {helpPath,helpArticles,type HelpTopic} from "@/lib/onboardingSupport/help";
import {useWorkspaceFinancialAccess} from "@/components/FinancialAccessBoundary";
const financialTopics=new Set<HelpTopic>(["billing","tax","payments","fees","subscription"]);
export function ContextHelp({topic,slug}:{topic:HelpTopic;slug?:string}){
 const workspaceAccess=useWorkspaceFinancialAccess();
 const [access,setAccess]=useState<{slug:string;allowed:boolean}|null>(null);
 useEffect(()=>{
  if(!slug||!financialTopics.has(topic))return;
  let live=true;
  const check=()=>{void fetch(`/api/workspace/${encodeURIComponent(slug)}/financial-access`,{cache:"no-store"})
   .then(r=>r.ok?r.json():null).then(data=>{if(live)setAccess({slug,allowed:data?.allowed===true});})
   .catch(()=>{if(live)setAccess({slug,allowed:false});});};
  check();window.addEventListener("focus",check);
  return()=>{live=false;window.removeEventListener("focus",check);};
 },[slug,topic]);
 if(slug&&financialTopics.has(topic)&&(workspaceAccess===false||access?.slug!==slug||!access.allowed))return null;
 return <p className="context-help"><Link href={helpPath(topic,slug)}>Help: {helpArticles[topic].title}</Link></p>;
}
