"use client";
import {useEffect,useRef,useState} from "react";

type Line={reference:string;amountCents:number;taxCents:number};
type TaxSource={id:string;label:string;displayMode:string;lines:Line[]};
const money=(c:number,currency:string)=>new Intl.NumberFormat("en-US",{style:"currency",currency}).format(c/100);
export function parseRefundDollars(value:string){
 if(!/^\d+(?:\.\d{1,2})?$/.test(value.trim()))return null;
 const [whole,fraction=""]=value.trim().split(".");
 const cents=Number(whole)*100+Number(fraction.padEnd(2,"0"));
 return Number.isSafeInteger(cents)&&cents>0?cents:null;
}
export default function RefundReviewForm({paymentId,available,currency,sources,deferred,requiresTax,amendments,action}:{
 paymentId:string;available:number;currency:string;sources:TaxSource[];deferred:TaxSource|null;requiresTax:boolean;
 amendments:Array<{id:string;allocation_cents:number}>;
 action:(form:FormData)=>void|Promise<void>;
}){
 const [hydrated,setHydrated]=useState(false);
 useEffect(()=>{setHydrated(true);},[]);
 const [open,setOpen]=useState(false),[mode,setMode]=useState<"Full Refund"|"Partial Refund">("Partial Refund"),[review,setReview]=useState(false),[amount,setAmount]=useState(""),
  [source,setSource]=useState(""),[lines,setLines]=useState<Record<string,{amount:string;tax:string}>>({}),
  [outside,setOutside]=useState(""),[reason,setReason]=useState(""),[error,setError]=useState("");
 const form=useRef<HTMLFormElement>(null),key=useRef("");
 const selected=source==="deferred"?deferred:sources.find(s=>s.id===source)??null;
 const cents=parseRefundDollars(amount);
 const allocation=Object.entries(lines).map(([reference,l])=>({reference,amountCents:Number(l.amount||0),taxCents:Number(l.tax||0)}))
  .filter(l=>l.amountCents||l.taxCents);
 const nonTax=outside===""?0:Number(outside);
 const total=allocation.reduce((n,l)=>n+l.amountCents+(selected?.displayMode==="exclusive"?l.taxCents:0),nonTax);
 function check(){
  if(reason.trim().length<3){setError("Enter a reason of at least 3 characters.");return;}
  if(!form.current?.reportValidity())return;
  if(cents===null||cents>available){setError("Enter an amount within the remaining refundable balance.");return;}
  if(requiresTax&&(!selected||!selected.lines.length)){setError("Select the original tax evidence.");return;}
  if(!Number.isSafeInteger(nonTax)||nonTax<0||allocation.some(l=>!Number.isSafeInteger(l.amountCents)||!Number.isSafeInteger(l.taxCents)||l.amountCents<0||l.taxCents<0||
    l.amountCents>(selected?.lines.find(x=>x.reference===l.reference)?.amountCents??0)||l.taxCents>(selected?.lines.find(x=>x.reference===l.reference)?.taxCents??0))){
   setError("Tax amounts must be whole cents within the original lines.");return;
  }
  if(selected&&(!allocation.length||total!==cents)){setError("Tax allocation and other amounts must equal the refund.");return;}
  setError("");setReview(true);
 }
 function close(){setOpen(false);setReview(false);setAmount("");setSource("");setLines({});setOutside("");setReason("");setError("");key.current="";}
 if(!hydrated)return <p role="status">Loading refund controls…</p>;
 if(available<=0)return <p>No remaining refundable amount.</p>;
 if(!open)return <div className="refund-mode-actions">{(["Full Refund","Partial Refund"] as const).map(choice=><button key={choice} type="button" className="sv-button sv-secondary" onClick={()=>{key.current=crypto.randomUUID();setMode(choice);setAmount(choice==="Full Refund"?(available/100).toFixed(2):"");setOpen(true);}}>{choice}</button>)}</div>;
 return <form ref={form} action={action} onChange={()=>setError("")} onSubmit={e=>{if(!review)e.preventDefault();}} className="refund-review-form">
  <input type="hidden" name="paymentId" value={paymentId}/>
  <input type="hidden" name="key" value={key.current}/>
  <input type="hidden" name="amountCents" value={cents??0}/>
  <input type="hidden" name="taxJobId" value={source==="deferred"?"":source}/>
  <input type="hidden" name="lines" value={JSON.stringify(allocation)}/>
  <input type="hidden" name="nonTaxCents" value={selected?nonTax:cents??0}/>
  <input type="hidden" name="reason" value={reason}/>
  <h3>{mode}</h3>
  <div hidden={review}>
   <label>Refund amount ({currency}) <input value={amount} onChange={e=>{setAmount(e.target.value);setMode(parseRefundDollars(e.target.value)===available?"Full Refund":"Partial Refund");}} inputMode="decimal" required/></label>
   <button type="button" onClick={()=>{setAmount((available/100).toFixed(2));setMode("Full Refund");setError("");}}>Use maximum {money(available,currency)}</button>
   {(requiresTax||sources.length>0)&&<>
    <p>Allocate the refund to the original tax lines. Amounts below are in cents.</p>
    <label>Original tax evidence <select value={source} onChange={e=>{setSource(e.target.value);setLines({});setOutside("");}}>
     <option value="">Select evidence</option>{deferred&&<option value="deferred">Accepted booking tax</option>}
     {sources.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
    </select></label>
    {selected&&<p>Original tax {money(selected.lines.reduce((n,l)=>n+l.taxCents,0),currency)} · {selected.displayMode==="inclusive"?"Tax inclusive":"Tax exclusive"}</p>}
    {selected&&!selected.lines.length&&<p role="alert">Original tax lines are missing. Confirmation is unavailable.</p>}
    {selected?.lines.map(l=><fieldset key={l.reference}><legend>{l.reference} · {l.amountCents} + {l.taxCents} tax</legend>
     {(["amount","tax"] as const).map(k=><label key={k}>{k==="amount"?"Line amount":"Tax"} (cents)
      <input type="number" min="0" step="1" max={k==="amount"?l.amountCents:l.taxCents} value={lines[l.reference]?.[k]??""}
       onChange={e=>setLines(prev=>({...prev,[l.reference]:{amount:prev[l.reference]?.amount??"",tax:prev[l.reference]?.tax??"",[k]:e.target.value}}))}/></label>)}
    </fieldset>)}
    {selected&&<label>Amount outside tax lines (cents)<input type="number" min="0" step="1" value={outside} onChange={e=>setOutside(e.target.value)}/></label>}
   </>}
   {amendments.length>0&&<label>Setup amendment <select name="amendmentId" defaultValue="" onChange={e=>{const a=amendments.find(a=>a.id===e.target.value);if(a)setAmount((a.allocation_cents/100).toFixed(2));}}><option value="">None</option>
    {amendments.map(a=><option key={a.id} value={a.id}>Setup refund {money(a.allocation_cents,currency)}</option>)}</select></label>}
   <label>Reason <textarea required minLength={3} maxLength={1000} value={reason} onChange={e=>{setReason(e.target.value);setError("");}}/></label>
   <button type="button" onClick={check}>Review request</button>
  </div>
  {review&&<div><h3>Review refund request</h3><p>{money(cents??0,currency)} · {reason}</p>
   {selected&&<div className="refund-tax-summary"><p>Original tax {money(selected.lines.reduce((n,l)=>n+l.taxCents,0),currency)}</p>
    <p>Proposed tax reversal {money(allocation.reduce((n,l)=>n+l.taxCents,0),currency)}</p><p>Non-tax refund amount {money((cents??0)-allocation.reduce((n,l)=>n+l.taxCents,0),currency)}</p>
    <p>Allocated total {money(total,currency)} · {selected.label}</p></div>}
   <label><input type="checkbox" name="confirm" value="yes" required/> Confirm this request</label>
   <button type="submit">Submit for review</button><button type="button" onClick={()=>setReview(false)}>Edit</button>
  </div>}
  {error&&<p role="alert">{error}</p>}
  <button type="button" onClick={close}>Cancel</button>
 </form>;
}
