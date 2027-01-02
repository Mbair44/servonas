"use client";
import {useState,useTransition} from "react";
import {useRouter} from "next/navigation";
import {expireUnpaidBalanceCheckout} from "@/app/app/[businessSlug]/jobs/[jobId]/manageBookingActions";

export function ExpireBalanceCheckout({slug,jobId,amountCents}:{slug:string;jobId:string;amountCents:number}){
 const router=useRouter(),[pending,start]=useTransition(),[error,setError]=useState<string|null>(null);
 return <div>
  <p>A customer checkout for ${(amountCents/100).toFixed(2)} is open. It blocks a card-on-file charge.</p>
  <button className="sv-button sv-secondary" type="button" disabled={pending} onClick={()=>start(async()=>{
   setError(null);const result=await expireUnpaidBalanceCheckout(slug,jobId);
   if(result.error)setError(result.error);else router.refresh();
  })}>{pending?"Checking checkout…":"Expire unpaid checkout"}</button>
  {error&&<p className="form-error" role="alert">{error}</p>}
 </div>;
}
