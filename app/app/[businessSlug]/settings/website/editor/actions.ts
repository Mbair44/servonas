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
 const asset=await signedEditorAsset(ctx.business.id,{id,storage_key:key,alt_text:alt},slug);
 return asset?{ok:true,asset}:{ok:false,message:"Image saved. Reload the library to view it."};
}

import {invalidateWebsitePresentation,rolloutEnabled} from "@/lib/website-builder/public-server";
import {publicationState,readRevision} from "@/lib/website-builder/publication-data";
import type {PublicationResult} from "@/lib/website-builder/publishing";

export async function loadEditorDraft(slug:string){
 const ctx=await editorContext(slug);
 const {data,error}=await ctx.supabase.from("website_visual_drafts").select("document,version")
  .eq("business_id",ctx.business.id).single();
 if(error||!validateDocument(data?.document))throw new Error("Could not load the saved draft.");
 return {document:data.document,version:Number(data.version)};
}
export async function loadEditorRevision(slug:string,id:string){return readRevision(slug,id);}
export async function publishEditorWebsite(slug:string,version:number,pointer:string|null):Promise<PublicationResult>{
 const ctx=await editorContext(slug);
 if(!Number.isSafeInteger(version)||version<1)return {ok:false,message:"Invalid draft version."};
 const draft=await loadEditorDraft(slug);
 if(draft.version!==version)return {ok:false,conflict:true,message:"The draft changed. Review the latest draft before publishing."};
 if(!mayPublishTemplate(ctx.entitlementSummary.entitlement,draft.document.template)||!validEditorColors(draft.document))
  return {ok:false,message:"Choose an eligible template and accessible text colors before publishing."};
 const {error}=await ctx.supabase.rpc("website_visual_publish_checked",{b:ctx.business.id,expected:version,expected_pointer:pointer});
 if(error)return {ok:false,conflict:error.code==="40001",message:error.code==="40001"?
  "The draft or published version changed. Refresh the review before publishing.":
  error.code==="23505"?"A page URL conflicts with an existing website route. Choose a different URL.":error.code==="22023"?"An image is missing from storage. Replace it in the draft and try again.":"Publication failed. Check template eligibility, media and rental selections."};
 invalidateWebsitePresentation(ctx.business.id);
 return {ok:true,state:await publicationState(ctx)};
}
export async function rollbackEditorWebsite(slug:string,revision:string,pointer:string|null):Promise<PublicationResult>{
 const ctx=await editorContext(slug);
 if(!/^[0-9a-f-]{36}$/i.test(revision))return {ok:false,message:"Invalid revision."};
 const doc=await readRevision(slug,revision);
 if(!doc||!mayPublishTemplate(ctx.entitlementSummary.entitlement,doc.template))
  return {ok:false,message:"This revision is unavailable or its template is no longer eligible."};
 const {error}=await ctx.supabase.rpc("website_visual_rollback_checked",{b:ctx.business.id,revision,expected_pointer:pointer});
 if(error)return {ok:false,conflict:error.code==="40001",message:error.code==="40001"?
  "The published version changed. Refresh history before rollback.":"Rollback failed. Check the revision's rental selections."};
 invalidateWebsitePresentation(ctx.business.id);
 return {ok:true,state:await publicationState(ctx)};
}
export async function refreshEditorPublication(slug:string){return publicationState(await editorContext(slug));}

export async function moreEditorRevisions(slug:string,offset:number){
 if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)throw new Error("Invalid history offset.");
 return publicationState(await editorContext(slug),offset);
}

export async function changeEditorRenderer(slug:string,target:"legacy"|"builder",confirmed:boolean):Promise<PublicationResult>{
 const ctx=await editorContext(slug);
 if(!confirmed||!["legacy","builder"].includes(target))return {ok:false,message:"Confirmation required."};
 if(target==="builder"&&(ctx.role!=="owner"||!await rolloutEnabled()))return {ok:false,message:"Website activation is currently unavailable."};
 const {error}=await ctx.supabase.rpc("website_visual_set_renderer",{b:ctx.business.id,target,confirmed});
 if(error)return {ok:false,message:"The website could not be switched. Check the published version and current plan."};
 invalidateWebsitePresentation(ctx.business.id);
 return {ok:true,state:await publicationState(ctx)};
}
