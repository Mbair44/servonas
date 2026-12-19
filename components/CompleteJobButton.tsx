"use client";
import {useState} from "react";

export function CompleteJobButton({action,manifest,fingerprint,requestId,hasException,office,canDefer}:{action:(form:FormData)=>void|Promise<void>;manifest?:{key:string;name:string;quantity:number}[];fingerprint?:string;requestId:string;hasException?:boolean;office?:boolean;canDefer?:boolean}){
 const [open,setOpen]=useState(false);
 const [reporting,setReporting]=useState(false);
 return <>
  <button type="button" className="sv-button" onClick={()=>{setReporting(false);setOpen(true);}}>Complete Job</button>
  {open&&<div className="workflow-dialog-backdrop"><section role="dialog" aria-modal="true" aria-label={manifest?.length?"Verify equipment returned":"Confirm job completion"} className="workspace-panel workflow-dialog">
   <h2>{reporting?"Report equipment issues":manifest?.length?"Verify equipment returned":"Confirm job completion"}</h2>
   <p>{reporting?"Enter the quantities returned, damaged and missing. Inventory remains reserved for review.":manifest?.length?"Confirm that all listed equipment has physically returned.":"Complete this job?"}</p>
   <form action={action}>
    <input type="hidden" name="status" value="completed"/>
    <input type="hidden" name="requestId" value={requestId}/>
    {fingerprint&&<input type="hidden" name="returnFingerprint" value={fingerprint}/>}
    {hasException&&!reporting&&(office?<label>Office resolution note<input name="resolutionNote" required maxLength={1000}/></label>:<p>Office review is required before confirming this return.</p>)}
    {canDefer&&!reporting&&<label><input type="checkbox" name="deferPayment"/> Complete without charging now</label>}
    {reporting&&<input type="hidden" name="returnOutcome" value="exception"/>}
    {manifest?.map(item=><div className="workflow-equipment-line" key={item.key}>
     <strong>{item.quantity} × {item.name}</strong>
     {reporting&&<div>{(["returned","damaged","missing"] as const).map(field=><label key={field}>{field}
      <input type="number" min="0" max={item.quantity} required name={`${field}:${item.key}`} defaultValue={field==="returned"?item.quantity:0}/></label>)}</div>}
     {reporting&&<input type="hidden" name="equipmentKey" value={item.key}/>}
    </div>)}
    <button className="sv-button" disabled={Boolean(hasException&&!office&&!reporting)}>{reporting?"Save equipment report":"Confirm & Complete Job"}</button>
    {!!manifest?.length&&<button type="button" className="sv-button sv-secondary" onClick={()=>setReporting(!reporting)}>{reporting?"Back to confirmation":"Report missing or damaged"}</button>}
    <button type="button" className="sv-button sv-secondary" onClick={()=>setOpen(false)}>Cancel</button>
   </form>
  </section></div>}
 </>;
}
