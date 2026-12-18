"use client";
import {useState} from "react";
export function WebsiteLaunchPreview({slug}:{slug:string}){
 const [mode,setMode]=useState<"closed"|"desktop"|"mobile">("closed");
 const url=`/app/${encodeURIComponent(slug)}/settings/website/preview`;
 return <section className="setup-launch-preview">
  <h3>Website preview</h3>
  <div className="setup-navigation">
   <button type="button" className="text-button" aria-pressed={mode==="desktop"} onClick={()=>setMode("desktop")}>Desktop preview</button>
   <button type="button" className="text-button" aria-pressed={mode==="mobile"} onClick={()=>setMode("mobile")}>Mobile preview</button>
   {mode!=="closed"&&<button type="button" className="text-button" onClick={()=>setMode("closed")}>Close preview</button>}
  </div>
  {mode!=="closed"&&<iframe title={mode+" website preview"} src={url} className={mode==="mobile"?"setup-preview-mobile":"setup-preview-desktop"}/>}
  <a href={url} target="_blank" rel="noreferrer">Open full preview in a new tab</a>
 </section>;
}
