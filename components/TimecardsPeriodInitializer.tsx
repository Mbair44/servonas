"use client";

import {useCallback,useEffect,useRef,useState,useTransition} from "react";
import {useRouter} from "next/navigation";
import type {TimecardsInitialization} from "@/app/app/[businessSlug]/timecards/actions";

export function TimecardsPeriodInitializer({action}:{action:()=>Promise<TimecardsInitialization>}){
 const router=useRouter(),started=useRef(false),[pending,startTransition]=useTransition(),[result,setResult]=useState<TimecardsInitialization|null>(null);
 const run=useCallback(()=>startTransition(async()=>{const next=await action();setResult(next);if(next.ok)router.refresh();}),[action,router]);
 useEffect(()=>{if(!started.current){started.current=true;run();}},[run]);
 if(pending)return <div className="workspace-notice">Preparing current and upcoming pay periods…</div>;
 if(result?.ok&&result.generated)return <div className="workspace-notice success">Pay periods are ready. Refreshing Timecards…</div>;
 if(result&&!result.ok)return <div className="workspace-notice error"><p>{result.message}</p>{result.reason==="failed"&&<button className="sv-button" onClick={run}>Retry Generation</button>}</div>;
 return null;
}
