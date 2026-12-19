"use client";
import {useState} from "react";

export type CompletionEquipment = {
  manifest?: {key:string;name:string;quantity:number}[];
  fingerprint?: string;
  requestId: string;
  hasException?: boolean;
  office?: boolean;
  canDefer?: boolean;
};

type CompletionAction = (form:FormData)=>void|Promise<void>;

export function CompletionDialog({action,onClose,reportAction,...equipment}:CompletionEquipment & {
  action:CompletionAction; onClose:()=>void; reportAction?:CompletionAction;
}) {
  const {manifest,fingerprint,requestId,hasException,office,canDefer}=equipment;
  const [reporting,setReporting]=useState(false);
  return <div className="workflow-dialog-backdrop"><section role="dialog" aria-modal="true" aria-label={manifest?.length?"Verify equipment returned":"Confirm job completion"} className="workspace-panel workflow-dialog">
    <h2>{reporting?"Report equipment issues":manifest?.length?"Verify equipment returned":"Confirm job completion"}</h2>
    <p>{reporting?"Enter the quantities returned, damaged and missing. Inventory remains reserved for review.":manifest?.length?"Confirm that all listed equipment has physically returned.":"Complete this job?"}</p>
    <form action={reporting&&reportAction?reportAction:action}>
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
      {!!manifest?.length&&<button type="button" className="sv-button sv-secondary" onClick={()=>setReporting(!reporting)}>{reporting?"Back to confirmation":"Report Missing or Damaged Items"}</button>}
      <button type="button" className="sv-button sv-secondary" onClick={onClose}>Cancel</button>
    </form>
  </section></div>;
}

export function CompleteJobButton({action,...equipment}:CompletionEquipment & {action:CompletionAction}) {
  const [open,setOpen]=useState(false);
  return <><button type="button" className="sv-button" onClick={()=>setOpen(true)}>Complete Job</button>
    {open&&<CompletionDialog {...equipment} action={action} onClose={()=>setOpen(false)}/>}
  </>;
}
