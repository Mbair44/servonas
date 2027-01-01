import {requireWorkspaceWebsiteAccess} from "../workspace";
import {getSupabaseAdmin} from "../supabaseAdmin";
import {mayPublishTemplate} from "./policy";
import {templateIds} from "./registry";
import {validateDocument} from "./document";
import type {EditorData,EditorAsset} from "./editor-types";

export const visualMediaBucket="website-visual-media";
export async function editorContext(slug:string){
 const ctx=await requireWorkspaceWebsiteAccess(slug);
 // Platform access uses a service key and has no tenant user session for the RPCs.
 if(ctx.isPlatformAdmin || !["owner","admin"].includes(ctx.role))throw new Error("Owner or admin access required.");
 return ctx;
}
export async function signedEditorAsset(businessId:string,row:{id:string;storage_key:string;alt_text:string},slug?:string):Promise<EditorAsset|null>{
 if(!row.storage_key.startsWith(businessId+"/"))return null;
 if(slug)return {id:row.id,businessId,src:"/api/website-visual-media/"+encodeURIComponent(slug)+"/"+row.id,alt:row.alt_text,width:1200,height:800};
 const admin=getSupabaseAdmin();
 if(!admin)return null;
 const {data,error}=await admin.storage.from(visualMediaBucket).createSignedUrl(row.storage_key,3600);
 if(error||!data)return null;
 return {id:row.id,businessId,src:data.signedUrl,alt:row.alt_text,width:1200,height:800};
}
export async function loadEditor(slug:string):Promise<EditorData>{
 const ctx=await editorContext(slug);
 const {supabase,business,role,entitlementSummary}=ctx;
 const b=business.id;
 const [draft,assets,items,categories,booking,territories,settings]=await Promise.all([
  supabase.from("website_visual_drafts").select("document,version").eq("business_id",b).maybeSingle(),
  supabase.from("website_visual_assets").select("id,storage_key,alt_text").eq("business_id",b).order("created_at",{ascending:false}),
  supabase.from("jira127_financial_inventory_items").select("id,name,description,daily_price_cents,category_id,category,active,image_url").eq("business_id",b).eq("active",true).order("name"),
  supabase.from("rental_inventory_categories").select("id,name").eq("business_id",b).order("name"),
  supabase.from("booking_settings").select("enabled,public_slug").eq("business_id",b).maybeSingle(),
  supabase.from("workforce_territories").select("name").eq("business_id",b).eq("is_active",true),
  supabase.from("business_website_settings").select("google_reviews").eq("business_id",b).maybeSingle(),
 ]);
 if(draft.error||assets.error||items.error||categories.error)throw new Error("Website editor data could not be loaded. Check the local schema and workspace access.");
 if(draft.data&&!validateDocument(draft.data.document))throw new Error("The saved draft has an unsupported format.");
 const inventory=(items.data??[]).map(i=>({id:i.id,businessId:b,active:i.active,name:i.name,description:i.description??"",
  priceCents:i.daily_price_cents??null,imageId:i.image_url?i.id:null,categoryId:i.category_id,category:i.category??undefined}));
 const images=(items.data??[]).filter(i=>typeof i.image_url==="string"&&/^https:\/\//i.test(i.image_url)).map(i=>({
  id:i.id,businessId:b,src:i.image_url,alt:i.name,width:1200,height:800}));
 const reviews=(Array.isArray(settings.data?.google_reviews)?settings.data.google_reviews:[])
  .filter((r:Record<string,unknown>)=>r&&typeof r.author==="string"&&typeof r.text==="string"&&typeof r.rating==="number")
  .map((r:{author:string;text:string;rating:number})=>({businessId:b,author:r.author,quote:r.text,rating:r.rating}));
 const presentation={businessId:b,name:business.name,phone:business.phone??null,email:business.email??null,
  images,inventory,areas:(territories.data??[]).map(t=>({businessId:b,name:t.name})),reviews,
  booking:booking.data?{businessId:b,publicSlug:booking.data.public_slug,enabled:booking.data.enabled}:null};
 const signed=await Promise.all((assets.data??[]).map(row=>signedEditorAsset(b,row,slug)));
 const {publicationState}=await import("./publication-data");
 const publication=await publicationState(ctx);
 return {publication,timezone:business.timezone??"America/Phoenix",slug,name:business.name,businessId:b,role,
  eligible:templateIds.filter(id=>mayPublishTemplate(entitlementSummary.entitlement,id)),
  draft:draft.data?{document:draft.data.document,version:Number(draft.data.version)}:null,
  assets:signed.filter((a):a is EditorAsset=>!!a),
  presentation,inventory,
  categories:categories.data??[]};
}
