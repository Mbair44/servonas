"use client";
import {useEffect,useRef,useState} from "react";
import {AutomaticCheckoutQuoteStore,type ExpiringQuote} from "@/lib/automaticCheckoutQuote";

export function useAutomaticCheckoutQuote<T extends ExpiringQuote>(key:string|null,load:(key:string,signal:AbortSignal)=>Promise<T>){
  const store=useRef<AutomaticCheckoutQuoteStore<T>|null>(null);
  if(!store.current)store.current=new AutomaticCheckoutQuoteStore<T>();
  const hasCompleted=useRef(false);
  const loader=useRef(load);
  loader.current=load;
  const [cycle,setCycle]=useState(0);
  const [result,setResult]=useState<{key:string;quote?:T;error?:string}|null>(null);
  useEffect(()=>{
    const current=store.current!;
    if(!key){current.cancel();hasCompleted.current=false;return;}
    let live=true;
    let expiry:ReturnType<typeof setTimeout>|undefined;
    let expiresAt=0;
    const scheduledAt=performance.now();
  const delay=hasCompleted.current?250:0;
    const timer=setTimeout(()=>{
      performance.measure("checkout.quote.debounce",{start:scheduledAt,end:performance.now()});
      void current.request(key,signal=>loader.current(key,signal)).then(quote=>{
        if(!live)return;
        hasCompleted.current=true;
        expiresAt=quote.expiresAt;
        setResult({key,quote});
        expiry=setTimeout(()=>{
          current.clear(key);
          setResult(null);
          if(document.visibilityState!=="hidden")setCycle(n=>n+1);
        },Math.max(1000,quote.expiresAt-Date.now()-1000));
      }).catch(error=>{
        if(live)setResult({key,error:error instanceof Error?error.message:"Pricing could not be confirmed."});
      });
    },delay);
    const resume=()=>{
      if(document.visibilityState==="visible"&&expiresAt>0&&expiresAt<=Date.now()+1000){
        current.clear(key);
        setResult(null);
        setCycle(n=>n+1);
      }
    };
    document.addEventListener("visibilitychange",resume);
    return ()=>{live=false;clearTimeout(timer);if(expiry)clearTimeout(expiry);current.cancel();document.removeEventListener("visibilitychange",resume);};
  },[key,cycle]);
  const retry=()=>{if(key)store.current!.clear(key);setResult(null);setCycle(n=>n+1);};
  const current=result?.key===key?result:null;
  return {quote:current?.quote??null,error:current?.error??"",updating:Boolean(key&&!current),retry};
}
