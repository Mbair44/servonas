"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {WebsiteDocument} from "./document";
import type {EditorActions} from "./editor-types";
export type SaveStatus="saved"|"unsaved"|"saving"|"failed"|"conflict";
export function useDraftAutosave(doc:WebsiteDocument|undefined,initialVersion:number,actions:EditorActions,valid:boolean){
 const initial=doc?JSON.stringify(doc):"";
 const [saved,setSaved]=useState(initial);
 const [status,setStatus]=useState<SaveStatus>("saved");
 const [message,setMessage]=useState("");
 const version=useRef(initialVersion),savedRef=useRef(initial),current=useRef(doc),validRef=useRef(valid);
 const flight=useRef<Promise<number|null>|null>(null),blocked=useRef(false);
 current.current=doc;validRef.current=valid;
 const saveNow=useCallback(async():Promise<number|null>=>{
  if(flight.current){
   const result=await flight.current;
   if(result===null)return null;
   if(JSON.stringify(current.current)!==savedRef.current)return saveNow();
   return result;
  }
  const snapshot=current.current;
  if(!snapshot||!validRef.current||blocked.current)return null;
  const serialized=JSON.stringify(snapshot);
  if(serialized===savedRef.current){setStatus("saved");setMessage("");return version.current;}
  const task=(async()=>{
   setStatus("saving");setMessage("");
   try{
    const result=await actions.save(version.current,structuredClone(snapshot));
    if(!result.ok){
     blocked.current=!!result.conflict;setStatus(result.conflict?"conflict":"failed");setMessage(result.message);return null;
    }
    version.current=result.version;savedRef.current=serialized;setSaved(serialized);
    setStatus(JSON.stringify(current.current)!==serialized?"unsaved":"saved");return result.version;
   }catch{
    setStatus("failed");setMessage("Connection lost. Your changes remain in this editor. Retry saving when connected.");return null;
   }
  })();
  flight.current=task;
  try{return await task;}finally{flight.current=null;}
 },[actions]);
 const fingerprint=doc?JSON.stringify(doc):"";
 const dirty=!!doc&&(fingerprint!==saved||status==="saving");
 useEffect(()=>{
  if(!dirty||!valid||status==="saving"||status==="failed"||status==="conflict")return;
  setStatus("unsaved");
  const timer=window.setTimeout(()=>{void saveNow();},900);
  return ()=>window.clearTimeout(timer);
 },[fingerprint,dirty,valid,status,saveNow]);
 useEffect(()=>{
  const online=()=>{if(!blocked.current&&savedRef.current!==JSON.stringify(current.current))void saveNow();};
  window.addEventListener("online",online);return ()=>window.removeEventListener("online",online);
 },[saveNow]);
 const rebase=(remote:WebsiteDocument,remoteVersion:number)=>{
  version.current=remoteVersion;savedRef.current=JSON.stringify(remote);setSaved(savedRef.current);
  blocked.current=false;setMessage("");setStatus("unsaved");
 };
 const retry=()=>{if(!blocked.current){setStatus("unsaved");void saveNow();}};
 return {version:version.current,status:status==="conflict"||status==="failed"?status:dirty?status:"saved" as SaveStatus,dirty,message,saveNow,rebase,retry};
}
