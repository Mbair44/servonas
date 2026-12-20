"use server";
import {randomUUID} from "node:crypto";
import {editorContext,signedEditorAsset,visualMediaBucket} from "@/lib/website-builder/editor-data";
import {validateDocument,type WebsiteDocument} from "@/lib/website-builder/document";
import {createDefaultWebsiteDocument} from "@/lib/website-builder/default-document";
import {isTemplateId,type TemplateId} from "@/lib/website-builder/registry";
import {mayPublishTemplate} from "@/lib/website-builder/policy";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import type {SaveResult,UploadResult} from "@/lib/website-builder/editor-types";

export async function saveEditorDraft(slug:string,version:number,document:WebsiteDocument):Promise<SaveResult>{
 const ctx=await editorContext(slug);
 if(!Number.isSafeInteger(version)||version<1||!validateDocument(document))return {ok:false,message:"Check the draft fields and page URLs."};
 if(!mayPublishTemplate(ctx.entitlementSummary.entitlement,document.template))return {ok:false,message:"Your plan does not include this template."};
 if(!validEditorColors(document))return {ok:false,message:"Text and background colors need a contrast ratio of at least 4.5."};
 const {data,error}=await ctx.supabase.rpc("website_visual_save",{b:ctx.business.id,expected:version,d:document});
 if(error)return {ok:false,conflict:error.code==="40001",message:error.code==="40001"?"Another editor saved this draft. Reload to review their changes before saving.":"Draft could not be saved. Check your media and rental selections."};
 return {ok:true,version:Number(data)};
}
function luminance(hex:string){
 const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return c[0]*.2126+c[1]*.7152+c[2]*.0722;
}
function validEditorColors(d:WebsiteDocument){
 const a=luminance(d.tokens.secondary),b=luminance(d.tokens.background);
 return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5;
}
export async function startEditorDraft(slug:string,template:TemplateId):Promise<{ok:true;document:WebsiteDocument;version:number}|{ok:false;message:string}>{
 const ctx=await editorContext(slug);
 if(ctx.role!=="owner")return {ok:false,message:"Only the owner can opt in."};
 if(!isTemplateId(template)||!mayPublishTemplate(ctx.entitlementSummary.entitlement,template))return {ok:false,message:"This template is unavailable on your plan."};
 const doc=createDefaultWebsiteDocument(template,ctx.business.name);
 doc.appearance={button:"solid"};doc.seo.description="";
 for(const page of doc.pages)for(const section of page.sections){
  section.body="";section.blocks=[];section.faqs=[];
  if(section.type==="hero")section.heading=ctx.business.name.slice(0,180);
 }
 const {error}=await ctx.supabase.rpc("website_visual_opt_in",{b:ctx.business.id,d:doc});
 return error?{ok:false,message:"Could not start the draft. It may already exist."}:{ok:true,document:doc,version:1};
}
export async function uploadEditorImage(slug:string,form:FormData):Promise<UploadResult>{
 const ctx=await editorContext(slug);
 const file=form.get("file"),alt=String(form.get("alt")??"").trim();
 if(!(file instanceof File)||!file.size||file.size>8*1024*1024||!alt||alt.length>500||/[<>\u0000-\u001f]/.test(alt))
  return {ok:false,message:"Choose a JPEG, PNG or WebP up to 8 MB and enter a description."};
 const bytes=new Uint8Array(await file.arrayBuffer());
 const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const png=[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
 const webp=String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP";
 if(!jpeg&&!png&&!webp)return {ok:false,message:"The file is not a supported image."};
 const admin=getSupabaseAdmin();
 if(!admin)return {ok:false,message:"Media storage is unavailable."};
 const ext=jpeg?"jpg":png?"png":"webp",type=jpeg?"image/jpeg":png?"image/png":"image/webp";
 const key=ctx.business.id+"/"+randomUUID()+"."+ext;
 const {error:uploadError}=await admin.storage.from(visualMediaBucket).upload(key,bytes,{contentType:type,upsert:false});
 if(uploadError)return {ok:false,message:"Image upload failed."};
 const {data:id,error}=await ctx.supabase.rpc("website_visual_register_asset",{b:ctx.business.id,storage_key:key,alt});
 if(error||!id){await admin.storage.from(visualMediaBucket).remove([key]);return {ok:false,message:"Image registration failed."};}
 const asset=await signedEditorAsset(ctx.business.id,{id,storage_key:key,alt_text:alt});
 return asset?{ok:true,asset}:{ok:false,message:"Image saved. Reload the library to view it."};
}
