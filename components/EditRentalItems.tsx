"use client";
import {useEffect,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import styles from "./EditRentalItems.module.css";
import {BookingPaymentAuthorizationControls} from "./BookingPaymentAuthorizationControls";

type Line={id:string;productId:string;name:string;quantity:number;unitPriceCents:number;imageUrl:string|null;removable:boolean};
type Product={id:string;name:string;category:string;priceCents:number;imageUrl:string|null;allowQuantity:boolean;availableQuantity:number|null};
type Editor={reviewReasons?:string[];bookingNumber:number;lines:Line[];products:Product[];discountBasisPoints:number;totalCents:number;paidCents:number;balanceDueCents:number;taxCents:number};
type Summary={addition?:{plan:{grossCents:number;discountCents:number}}|null;original:{totalCents:number;paidCents:number;taxCents:number};revised:{totalCents:number;balanceDueCents:number;taxCents:number};plan:{grossCents:number;discountCents:number}};
type Preview={summary:Summary;displayedSummaryHash:string;amendmentId?:string;revisionId?:string};
class AmendmentRequestError extends Error {
 constructor(message:string,public rejected:boolean){super(message);}
}
const money=(c:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(c/100);

export function EditRentalItems({businessSlug,bookingId,authorizationAvailable=false}:{businessSlug:string;bookingId:string;authorizationAvailable?:boolean}) {
 const dialog=useRef<HTMLDialogElement>(null),router=useRouter();
 const [data,setData]=useState<Editor|null>(null),[open,setOpen]=useState(false),[busy,setBusy]=useState(false);
 const [error,setError]=useState(""),[query,setQuery]=useState(""),[category,setCategory]=useState("All");
 const [adds,setAdds]=useState<Record<string,number>>({}),[removes,setRemoves]=useState<Record<string,number>>({});
 const [discountOK,setDiscountOK]=useState(false),[reason,setReason]=useState(""),[acceptance,setAcceptance]=useState(false),[acceptReason,setAcceptReason]=useState("");
 const [preview,setPreview]=useState<Preview|null>(null),[proposal,setProposal]=useState<Preview|null>(null),[accepted,setAccepted]=useState(false);
 const [notifyCustomer,setNotifyCustomer]=useState(false);
 const [done,setDone]=useState(false),[uncertain,setUncertain]=useState(false);
 const key=useRef(""),dirty=Object.values(adds).some(Boolean)||Object.values(removes).some(Boolean);
 const base='/api/workspace/'+encodeURIComponent(businessSlug)+'/amendments/';
 async function post(path:string,body:unknown) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
  try{
   const response=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:controller.signal});
   const result=await response.json();
   if(!response.ok)throw new AmendmentRequestError(result.error??"Request failed.",result.outcome==="rejected"||
    (result.outcome!=="unknown"&&response.status>=400&&response.status<500&&response.status!==408));
   return result;
  }catch(e){
   if(e instanceof AmendmentRequestError)throw e;
   throw new AmendmentRequestError("The request timed out or the connection was lost.",false);
  }finally{clearTimeout(timer);}
 }
 function reset() {
  setNotifyCustomer(false);setAdds({});setRemoves({});setPreview(null);setProposal(null);setAccepted(false);setDone(false);setUncertain(false);
  setDiscountOK(false);setReason("");setAcceptance(false);setAcceptReason("");setError("");setQuery("");setCategory("All");key.current="";
 }
 async function show() {
  reset();setOpen(true);dialog.current?.showModal();setBusy(true);
  try{
   const response=await fetch(base+'package-editor?bookingId='+encodeURIComponent(bookingId),{cache:"no-store"});
   const result=await response.json();if(!response.ok)throw new Error(result.error??"Editor unavailable.");
   setData(result);
  }catch(e){setData(null);setError(e instanceof Error?e.message:"Editor unavailable.");}
  finally{setBusy(false);}
 }
 function close() {
  if(busy||uncertain)return;
  if(dirty&&!done&&!window.confirm("Discard unsaved rental changes?"))return;
  dialog.current?.close();setOpen(false);setData(null);reset();
 }
 useEffect(()=>{
  if(!open||!dirty||done)return;
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
  window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
 },[open,dirty,done]);
 function change(kind:"add"|"remove",id:string,n:number) {
  const setter=kind==="add"?setAdds:setRemoves;
  setter(prev=>{const next={...prev};if(n<=0)delete next[id];else next[id]=n;return next;});
  setPreview(null);setError("");key.current="";
 }
 const removing=Object.values(removes).some(Boolean);
 const payload=()=>removing?{bookingId,removals:Object.entries(removes).map(([bookingItemId,quantity])=>({bookingItemId,quantity})),
    ...(Object.keys(adds).length?{additions:Object.entries(adds).map(([inventoryItemId,quantity])=>({inventoryItemId,quantity})),
     discountBasisPoints:data?.discountBasisPoints??0,discountAuthorized:discountOK}:{}),authorizationReason:reason.trim()}
  :{bookingId,additions:Object.entries(adds).map(([inventoryItemId,quantity])=>({inventoryItemId,quantity})),
    discountAuthorized:true,discountBasisPoints:data?.discountBasisPoints??0,authorizationReason:reason.trim()||"No historical discount"};
 const proposalPath=removing?"package-removal-proposal":"package-proposal";
 async function review() {
  setBusy(true);setError("");setPreview(null);
  try{setPreview(await post(proposalPath,{...payload(),action:"preview"}));}
  catch(e){setError(e instanceof Error?e.message:"Preview unavailable.");}
  finally{setBusy(false);}
 }
 async function saveProposal() {
  if(!preview)return;setBusy(true);setError("");
  try{if(!key.current)key.current=crypto.randomUUID();
   setProposal(await post(proposalPath,{...payload(),action:"propose",displayedSummaryHash:preview.displayedSummaryHash,idempotencyKey:key.current}));}
  catch(e){setError(e instanceof Error?e.message:"Proposal unavailable.");setPreview(null);}
  finally{setBusy(false);}
 }
 async function recordAcceptance() {
  if(!proposal||!acceptance||!acceptReason.trim())return;setBusy(true);setError("");
  try{await post("accept",{bookingId,revisionId:proposal.revisionId,displayedSummaryHash:proposal.displayedSummaryHash,
   customerAcceptanceRecorded:true,reason:acceptReason.trim()});setAccepted(true);}
  catch(e){setError(e instanceof Error?e.message:"Acceptance unavailable.");}
  finally{setBusy(false);}
 }
 async function commit() {
  if(!proposal||!accepted)return;setBusy(true);setError("");
  try{
   const result=await post(removing?"package-removal-commit":"package-commit",{bookingId,amendmentId:proposal.amendmentId,revisionId:proposal.revisionId,notifyCustomer});
   if(result.committed!==true)throw new Error("Commit could not be confirmed.");
   setUncertain(false);setDone(true);dialog.current?.close();setOpen(false);setData(null);router.refresh();
  }catch(e){
   if(e instanceof AmendmentRequestError&&e.rejected){
    setUncertain(false);setProposal(null);setPreview(null);setAccepted(false);setAcceptance(false);setAcceptReason("");key.current="";
    setError(e.message+" Review the changes again.");
   }else{
    setUncertain(true);setError((e instanceof Error?e.message:"Commit could not be confirmed.")+" Verify or retry the same amendment before making another change.");
   }
  }
  finally{setBusy(false);}
 }
 const categories=["All",...Array.from(new Set((data?.products??[]).map(p=>p.category).filter(Boolean))).sort()];
 const products=(data?.products??[]).filter(p=>(category==="All"||p.category===category)&&p.name.toLowerCase().includes(query.toLowerCase()));
 const locked=!!proposal||busy||Boolean(data?.reviewReasons?.length);
 return <>
  <button type="button" className="sv-button sv-secondary" onClick={show}>Edit Rental Items</button>
  {done&&!open&&<p role="status">Rental items updated. No payment was collected.</p>}
  <dialog ref={dialog} className={styles.dialog} onCancel={e=>{e.preventDefault();close();}} aria-labelledby="rental-editor-title">
   <header className={styles.header}><div><small>Booking {data?`#${data.bookingNumber}`:""}</small><h2 id="rental-editor-title">Edit rental items</h2></div>
    <button type="button" className="sv-button sv-secondary" disabled={busy||uncertain} onClick={close}>Close</button></header>
   {error&&<p role="alert" className={styles.error}>{error}</p>}
   {busy&&!data&&<p role="status">Loading rental items…</p>}
   {done?<div role="status" className={styles.success}><h3>Rental items updated</h3><p>The booking and balance were updated. No payment was collected.</p>
    {authorizationAvailable&&preview&&preview.summary.revised.balanceDueCents>preview.summary.original.totalCents-preview.summary.original.paidCents&&
     <BookingPaymentAuthorizationControls slug={businessSlug} bookingId={bookingId} afterAmendment/>}
    <button type="button" className="sv-button" onClick={close}>Done</button></div>:data&&<>
    {Boolean(data.reviewReasons?.length)&&<div role="status" className={styles.note}>
     <strong>Review required before editing</strong>{data.reviewReasons?.map(reason=><p key={reason}>{reason}</p>)}</div>}
    <p className={styles.note}>Package contents stay protected. Add, remove or replace independently priced items. Changes are saved only after confirmation.</p>
    <div className={styles.columns}><section><h3>Current rental items</h3>
     {data.lines.map(l=><article className={styles.row} key={l.id}>
      {l.imageUrl?<img className={styles.image} src={l.imageUrl} alt=""/>:<span className={styles.placeholder} aria-hidden>▦</span>}
      <div className={styles.name}><strong>{l.name}</strong><small>{money(l.unitPriceCents)} per unit · {l.quantity} reserved</small>
      {!l.removable&&<small>Package contents or financial and tax review prevent removal here. Contact the office to review the booking.</small>}</div>
      {l.removable&&<div className={styles.stepper}><button type="button" aria-label={`Remove one ${l.name}`} disabled={locked||(removes[l.id]??0)>=l.quantity} onClick={()=>change("remove",l.id,(removes[l.id]??0)+1)}>−</button>
       <span>{l.quantity-(removes[l.id]??0)}</span><button type="button" aria-label={`Undo removal of ${l.name}`} disabled={locked||!removes[l.id]} onClick={()=>change("remove",l.id,(removes[l.id]??0)-1)}>+</button></div>}
     </article>)}
    </section><section><h3>Add rental items</h3>
     <label className={styles.field}>Search inventory<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search products" disabled={locked}/></label>
     <label className={styles.field}>Category<select value={category} onChange={e=>setCategory(e.target.value)} disabled={locked}>
      {categories.map(c=><option key={c}>{c}</option>)}</select></label>
     <div className={styles.catalog}>{products.length===0&&<p>No matching eligible products.</p>}
      {products.map(p=><article className={styles.row} key={p.id}>
       {p.imageUrl?<img className={styles.image} src={p.imageUrl} alt=""/>:<span className={styles.placeholder} aria-hidden>▦</span>}
       <div className={styles.name}><strong>{p.name}</strong><small>{money(p.priceCents)} starting daily price</small>
        <small>{p.availableQuantity===null?"Availability checked at review":`~${p.availableQuantity} available for these dates`}</small></div>
       <div className={styles.stepper}><button type="button" aria-label={`Remove added ${p.name}`} disabled={locked||!adds[p.id]} onClick={()=>change("add",p.id,(adds[p.id]??0)-1)}>−</button>
        <span>{adds[p.id]??0}</span><button type="button" aria-label={`Add ${p.name}`} disabled={locked||(!p.allowQuantity&&!!adds[p.id])||(adds[p.id]??0)>=10000||(p.availableQuantity!==null&&(adds[p.id]??0)>=p.availableQuantity)} onClick={()=>change("add",p.id,(adds[p.id]??0)+1)}>+</button></div>
      </article>)}</div>
    </section></div>
    <section className={styles.summary}><h3>Financial summary</h3><dl><div><dt>Current total</dt><dd>{money(data.totalCents)}</dd></div>
     <div><dt>Already paid</dt><dd>{money(data.paidCents)}</dd></div><div><dt>Current balance</dt><dd>{money(data.balanceDueCents)}</dd></div>
     {preview&&<>{preview.summary.addition&&<><div><dt>Equipment added</dt><dd>+{money(preview.summary.addition.plan.grossCents)}</dd></div>
      <div><dt>Added discount</dt><dd>−{money(preview.summary.addition.plan.discountCents)}</dd></div></>}<div><dt>Equipment change</dt><dd>{removing?"−":"+"}{money(preview.summary.plan.grossCents)}</dd></div>
      <div><dt>Discount change</dt><dd>{removing?"+":"−"}{money(preview.summary.plan.discountCents)}</dd></div>
      <div><dt>Tax adjustment</dt><dd>{money(preview.summary.revised.taxCents-preview.summary.original.taxCents)}</dd></div>
      <div><dt>Revised total</dt><dd>{money(preview.summary.revised.totalCents)}</dd></div>
      <div><dt>Payments already received</dt><dd>{money(preview.summary.original.paidCents)}</dd></div>
      <div><dt>Revised outstanding</dt><dd>{money(preview.summary.revised.balanceDueCents)}</dd></div>
      <div><dt>Change in outstanding balance</dt><dd>{money(preview.summary.revised.balanceDueCents-(preview.summary.original.totalCents-preview.summary.original.paidCents))}</dd></div></>}
    </dl>
    {!proposal&&<><label className={styles.field}> {removing?"Reason for removal":"Discount authorization / change reason"}
     <input value={reason} disabled={busy} onChange={e=>{setReason(e.target.value);setPreview(null);key.current="";}} maxLength={1000}/></label>
     {(!removing||Object.keys(adds).length>0)&&data.discountBasisPoints>0&&<label className={styles.check}><input type="checkbox" checked={discountOK} onChange={e=>{setDiscountOK(e.target.checked);setPreview(null);}}/>
      I am authorized to extend the historical {(data.discountBasisPoints/100).toFixed(2)}% discount to additions.</label>}
     {!preview&&<button type="button" className="sv-button sv-secondary" disabled={locked||!dirty||((removing||data.discountBasisPoints>0)&&!reason.trim())||((!removing||Object.keys(adds).length>0)&&data.discountBasisPoints>0&&!discountOK)} onClick={review}>Review changes</button>}
     {preview&&<><p role="status">Saving this proposal records the revised pricing for review. It does not collect payment or authorize a card charge. Customer acceptance is required before the amendment can be committed.</p><button type="button" className="sv-button" disabled={busy} onClick={saveProposal}>Save proposal for customer acceptance</button></>}</>}
    {proposal&&!accepted&&<><label className={styles.field}>How and when did the customer accept?<input value={acceptReason} onChange={e=>setAcceptReason(e.target.value)} maxLength={1000}/></label>
     <label className={styles.check}><input type="checkbox" checked={acceptance} onChange={e=>setAcceptance(e.target.checked)}/>The customer accepted these terms.</label>
     <button type="button" className="sv-button" disabled={busy||!acceptance||!acceptReason.trim()} onClick={recordAcceptance}>Record acceptance</button></>}
    {accepted&&<><label className={styles.check}><input type="checkbox" checked={notifyCustomer} disabled={busy} onChange={e=>setNotifyCustomer(e.target.checked)}/> Request an updated customer confirmation</label><p>Saving clears previous automatic collection authorization. No charge or refund will be issued.</p>
     <button type="button" className="sv-button" disabled={busy} onClick={commit}>{uncertain?"Verify / retry same amendment":"Confirm and save changes"}</button></>}
    </section>
   </>}
  </dialog>
 </>;
}
