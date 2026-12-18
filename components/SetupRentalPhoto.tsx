"use client";
import {useState} from "react";
import {prepareRentalUpload} from "@/app/app/[businessSlug]/rental-inventory/actions";
import {createSupabaseBrowserClient} from "@/lib/supabaseBrowser";
import {optimizeImageForUpload,validateOptimizableImage} from "@/lib/browserImageOptimizer";

export function SetupRentalPhoto({slug}:{slug:string}){
 const [url,setUrl]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 return <div><label>Product photo <small>Optional · JPG, PNG or WebP, up to 8 MB</small>
  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={async e=>{
   const file=e.target.files?.[0];if(!file)return;
   setBusy(true);setError("");setUrl("");
   try{
    validateOptimizableImage(file,new Set(["image/jpeg","image/png","image/webp"]),8*1024*1024);
    const target=await prepareRentalUpload(slug,"image",file.name,file.type,file.size);
    if(!target.display||!target.thumb)throw new Error("Upload unavailable.");
    const optimized=await optimizeImageForUpload(file,{maxSourceBytes:8*1024*1024,maxDisplayLongEdge:1920,maxThumbLongEdge:560,quality:.78});
    const storage=createSupabaseBrowserClient().storage.from(target.bucket);
    const results=await Promise.all([
     storage.uploadToSignedUrl(target.display.path,target.display.token,optimized.display,{contentType:optimized.display.type,cacheControl:target.cacheControl}),
     storage.uploadToSignedUrl(target.thumb.path,target.thumb.token,optimized.thumb,{contentType:optimized.thumb.type,cacheControl:target.cacheControl})
    ]);
    if(results.some(r=>r.error))throw new Error("Photo upload failed.");
    setUrl(target.display.url);
   }catch{setError("Photo could not be uploaded. Try again or continue without it.");}finally{setBusy(false);}
  }}/></label>
  <input type="hidden" name="photo" value={url}/>
  {busy&&<p role="status">Uploading photo…</p>}{url&&<p role="status">Photo ready to save.</p>}
  {error&&<p role="alert">{error}</p>}
 </div>;
}
