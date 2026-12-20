"use client";
import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
import {saveMinimalRegistration,completeMinimalRegistration} from "@/app/setup/start/actions";
import {validRegistrationName} from "@/lib/minimalRegistration";

export function MinimalRegistrationSetup({initialName,initialVersion}:{initialName:string;initialVersion:number}){
 const [name,setName]=useState(initialName);
 const [status,setStatus]=useState<"saved"|"unsaved"|"saving"|"failed">(initialVersion>0?"saved":"unsaved");
 const [message,setMessage]=useState("");
 const [conflict,setConflict]=useState(false);
 const [submitting,setSubmitting]=useState(false);
 const nameRef=useRef(initialName),savedRef=useRef(initialVersion>0?initialName:"");
 const versionRef=useRef(initialVersion),conflictRef=useRef(false);
 const queue=useRef<Promise<boolean>>(Promise.resolve(true));
 const save=useCallback(()=>{
  const task=queue.current.then(async()=>{
   if(conflictRef.current)return false;
   const snapshot=nameRef.current;
   if(snapshot===savedRef.current&&versionRef.current>0)return true;
   if(!snapshot&&!versionRef.current)return true;
   setStatus("saving");
   try{
    const result=await saveMinimalRegistration(snapshot,versionRef.current);
    if(!result.ok){
     conflictRef.current=result.conflict;setConflict(result.conflict);
     setMessage(result.message);setStatus("failed");return false;
    }
    versionRef.current=result.data.version;savedRef.current=snapshot;
    setStatus(nameRef.current===snapshot?"saved":"unsaved");setMessage("");return true;
   }catch{setStatus("failed");setMessage("Connection lost. Your changes are still here. Try saving again.");return false;}
  });
  queue.current=task;
  return task;
 },[]);
 useEffect(()=>{
  if(conflict||submitting||name===savedRef.current)return;
  const timer=window.setTimeout(()=>{void save();},700);
  return ()=>window.clearTimeout(timer);
 },[name,conflict,submitting,save]);
 useEffect(()=>{
  const warn=(event:BeforeUnloadEvent)=>{
   if(nameRef.current!==savedRef.current){event.preventDefault();event.returnValue="";}
  };
  window.addEventListener("beforeunload",warn);
  return ()=>window.removeEventListener("beforeunload",warn);
 },[]);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(submitting||!validRegistrationName(nameRef.current)||conflict)return;
  setSubmitting(true);
  try{
   if(!await save()){setSubmitting(false);return;}
   const result=await completeMinimalRegistration(nameRef.current,versionRef.current);
   if(!result.ok){
    conflictRef.current=result.conflict;setConflict(result.conflict);
    setMessage(result.message);setSubmitting(false);return;
   }
   window.location.assign("/app/"+encodeURIComponent(result.data.slug)+"/setup");
  }catch{setMessage("Could not finish setup. Try again.");setSubmitting(false);}
 }
 return <form className="setup-form" onSubmit={submit}>
  <label>Business name<input autoComplete="organization" minLength={2} maxLength={120} required
   value={name} disabled={submitting} onChange={e=>{nameRef.current=e.target.value;setName(e.target.value);if(!conflictRef.current)setStatus("unsaved");}}/></label>
  <p role="status" aria-live="polite">{status==="saving"?"Saving…":status==="saved"?"Saved":status==="failed"?"Save needs attention":"Changes save automatically"}</p>
  {message&&<p role="alert">{message}</p>}
  {conflict?<div className="setup-nav-form">
   <button type="button" className="text-button" onClick={async()=>{try{await navigator.clipboard.writeText(nameRef.current);setMessage("Your name was copied.");}catch{setMessage("Select and copy the business name above before reloading.");}}}>Copy my name</button>
   <button type="button" className="text-button" onClick={()=>{if(window.confirm("Load the saved version? Your unsaved name will be replaced."))window.location.reload();}}>Load saved version</button>
  </div>:status==="failed"&&<button type="button" className="text-button" onClick={()=>void save()}>Retry save</button>}
  <button className="sv-button" disabled={submitting||conflict||!validRegistrationName(name)}>{submitting?"Creating workspace…":"Create workspace"}</button>
 </form>;
}
