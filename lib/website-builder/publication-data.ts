import {editorContext} from "./editor-data";
import {revisionRetention} from "./policy";
import type {PublicationState} from "./publishing";
import {validateDocument,type WebsiteDocument} from "./document";

export async function publicationState(ctx:Awaited<ReturnType<typeof editorContext>>,offset=0):Promise<PublicationState>{
 const {supabase,business}=ctx,b=business.id;
 const [site,rows]=await Promise.all([
  supabase.from("website_visual_sites").select("published_revision_id").eq("business_id",b).maybeSingle(),
  supabase.from("website_visual_revisions").select("id,created_at,created_by,draft_version,template:document->>template")
   .eq("business_id",b).order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+99),
 ]);
 if(site.error||rows.error)throw new Error("Could not load publication history.");
 const actors=new Map<string,string>();
 const admin=(await import("../supabaseAdmin")).getSupabaseAdmin();
 if(admin)await Promise.all([...new Set((rows.data??[]).map(r=>String(r.created_by)))].map(async id=>{
  const {data}=await admin.auth.admin.getUserById(id);
  if(data.user?.email)actors.set(id,data.user.email);
 }));
 const plan=ctx.entitlementSummary.entitlement?.entitlement_key;
 const retentionTarget=plan==="starter"||plan==="growth"||plan==="scale"?revisionRetention[plan]:null;
 return {retentionTarget,hasMore:(rows.data?.length??0)===100,pointer:site.data?.published_revision_id??null,timezone:business.timezone??"America/Phoenix",
  revisions:(rows.data??[]).map(r=>({id:r.id,template:String(r.template??""),createdAt:r.created_at,
   actor:actors.get(r.created_by)??String(r.created_by),draftVersion:Number(r.draft_version)}))};
}
export async function readRevision(slug:string,id:string):Promise<WebsiteDocument|null>{
 const ctx=await editorContext(slug);
 if(!/^[0-9a-f-]{36}$/i.test(id))return null;
 const {data,error}=await ctx.supabase.from("website_visual_revisions").select("document")
  .eq("business_id",ctx.business.id).eq("id",id).maybeSingle();
 return !error&&validateDocument(data?.document)?data.document:null;
}
