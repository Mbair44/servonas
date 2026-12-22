import "server-only";
import {cache} from "react";
import {unstable_cache,revalidateTag} from "next/cache";
import {resolveVerifiedWebsiteDomain} from "../businessWebsite";
import {getSupabaseAdmin} from "../supabaseAdmin";
import {createRenderContext,type WebsitePresentation} from "./rendering/presentation";
import {publishedDocument,publicBookingIdentity,publicPagePath,publicPageSlug,uuidPattern} from "./public-contract";
import {documentMediaIds,type WebsiteDocument} from "./document";
import {tenantCanonicalBase,tenantMetadata,publicSeoPlatformUrl} from "../publicTenantSeo";
import type {Metadata} from "next";

export const publicRendererEnabled=()=>process.env.WEBSITE_VISUAL_PUBLIC_ENABLED==="true";
export const websiteTag=(businessId:string)=>"website-visual:"+businessId;
export function invalidateWebsitePresentation(businessId:string){
 revalidateTag(websiteTag(businessId));
}
export async function rolloutEnabled(){
 if(!publicRendererEnabled())return false;
 const db=getSupabaseAdmin();if(!db)return false;
 const {data,error}=await db.from("website_visual_rollout").select("enabled").eq("singleton",true).maybeSingle();
 return !error&&data?.enabled===true;
}
// Only immutable documents are cached. Pointer, rollout and booking identity are read live.
async function readImmutable(b:string,site:string,revision:string){
 return unstable_cache(async()=>{
  const db=getSupabaseAdmin();if(!db)return null;
  const {data,error}=await db.from("website_visual_revisions").select("id,business_id,site_id,document,created_at")
   .eq("business_id",b).eq("site_id",site).eq("id",revision).maybeSingle();
  if(error||!data)return null;
  const document=publishedDocument({businessId:b,siteId:site,pointer:revision,revision:data});
  return document?{document,createdAt:String(data.created_at)}:null;
 },["website-visual-document",b,site,revision],{tags:[websiteTag(b)],revalidate:3600})();
}
export const loadPublicVisual=cache(async(b:string)=>{
 if(!uuidPattern.test(b)||!await rolloutEnabled())return null;
 const db=getSupabaseAdmin();if(!db)return null;
 const {data:access,error:accessError}=await db.rpc("platform_access_snapshot",{p_business_id:b});
 if(accessError||!access||access.suspended)return null;
 const {data:website,error:websiteError}=await db.from("business_website_settings").select("business_id")
  .eq("business_id",b).eq("status","published").maybeSingle();
 if(websiteError||!website)return null;
 const {data:site,error}=await db.from("website_visual_sites").select("id,business_id,renderer,published_revision_id")
  .eq("business_id",b).maybeSingle();
 if(error||!site||site.renderer!=="builder"||!site.published_revision_id)return null;
 const revision=await readImmutable(b,site.id,site.published_revision_id);
 if(!revision)return null;
 // A legacy page created after publication must keep its established URL.
 const {data:safe,error:safeError}=await db.rpc("website_visual_routes_safe",{b,d:revision.document});
 if(safeError||safe!==true)return null;
 return {businessId:b,siteId:site.id,revisionId:site.published_revision_id,...revision};
});
export function platformOrigin(){
 try{const u=new URL(publicSeoPlatformUrl);return u.protocol==="https:"?u.origin:"https://servonas.com";}
 catch{return "https://servonas.com";}
}
export async function liveBookingSlug(b:string){
 const db=getSupabaseAdmin();if(!db)return null;
 const {data,error}=await db.from("booking_settings").select("business_id,public_slug,enabled").eq("business_id",b).maybeSingle();
 if(error)return null;
 const slug=publicBookingIdentity(b,data);
 if(!slug)return null;
 const {data:bySlug,error:slugError}=await db.from("booking_settings").select("business_id,public_slug,enabled").eq("public_slug",slug).eq("enabled",true).maybeSingle();
 return !slugError&&publicBookingIdentity(b,bySlug)===slug?slug:null;
}
export async function loadPublicPresentation(b:string,revision:string,document:WebsiteDocument):Promise<WebsitePresentation|null>{
 const db=getSupabaseAdmin();if(!db)return null;
 const [business,items,areas,reviews,refs,booking]=await Promise.all([
  db.from("businesses").select("id,name,phone,email").eq("id",b).eq("is_deleted",false).maybeSingle(),
  db.from("inventory_items").select("id,name,description,daily_price_cents,image_url,category,category_id,active").eq("business_id",b).eq("active",true).order("name"),
  db.from("workforce_territories").select("name").eq("business_id",b).eq("is_active",true),
  db.from("business_website_settings").select("google_reviews").eq("business_id",b).maybeSingle(),
  db.from("website_visual_revision_assets").select("asset_id").eq("business_id",b).eq("revision_id",revision),
  liveBookingSlug(b),
 ]);
 if(business.error||!business.data||items.error||areas.error||reviews.error||refs.error)return null;
 const owned=new Set((refs.data??[]).map(r=>r.asset_id));
 if(documentMediaIds(document).some(id=>!owned.has(id)))return null;
 const {data:assets,error:assetError}=owned.size?await db.from("website_visual_assets").select("id,alt_text").eq("business_id",b).in("id",[...owned]):{data:[],error:null};
 if(assetError||assets?.length!==owned.size)return null;
 const media=(refs.data??[]).map(r=>({id:r.asset_id,businessId:b,src:`/api/website-public-media/${b}/${revision}/${r.asset_id}?w=800`,
  srcSet:[480,800,1200].map(w=>`/api/website-public-media/${b}/${revision}/${r.asset_id}?w=${w} ${w}w`).join(", "),alt:assets?.find(a=>a.id===r.asset_id)?.alt_text??"Website image",width:1200,height:800}));
 const inventory=(items.data??[]).map(i=>({id:i.id,businessId:b,active:i.active,name:i.name,description:i.description??"",
  priceCents:i.daily_price_cents??null,category:i.category??undefined,categoryId:i.category_id,imageId:i.image_url?i.id:null}));
 const itemImages=(items.data??[]).filter(i=>typeof i.image_url==="string"&&/^https:\/\//i.test(i.image_url))
  .map(i=>({id:i.id,businessId:b,src:i.image_url,alt:i.name,width:1200,height:800}));
 const quotes=(Array.isArray(reviews.data?.google_reviews)?reviews.data.google_reviews:[])
  .filter((r:Record<string,unknown>)=>r&&typeof r.author==="string"&&typeof r.text==="string"&&typeof r.rating==="number"&&Number.isFinite(r.rating))
  .map((r:{author:string;text:string;rating:number})=>({businessId:b,author:r.author,quote:r.text,rating:r.rating}));
 return {businessId:b,name:business.data.name,phone:business.data.phone??null,email:business.data.email??null,
  images:[...media,...itemImages],inventory,areas:(areas.data??[]).map(a=>({businessId:b,name:a.name})),reviews:quotes,
  booking:booking?{businessId:b,publicSlug:booking,enabled:true}:null};
}
export type PublicVisual=NonNullable<Awaited<ReturnType<typeof loadPublicVisual>>>;
export const publicVisualPage=cache(async(b:string,slug:string,base:string)=>{
 if(!publicPageSlug(slug))return null;
 const visual=await loadPublicVisual(b);if(!visual)return null;
 const page=visual.document.pages.find(p=>p.slug===slug);if(!page)return null;
 const data=await loadPublicPresentation(b,visual.revisionId,visual.document);if(!data)return null;
 const bookingHref=data.booking&&(process.env.WEBSITE_BOOKING_SIGNING_SECRET?.length??0)>=32?
  `${platformOrigin()}/api/website-booking/${b}`:null;
 const ctx=createRenderContext({document:visual.document,data,pageSlug:slug,
  pageHref:p=>publicPagePath(base,p.slug),bookingHref});
 return ctx?{visual,ctx,page,data}:null;
});
export const verifiedVisualDomain=cache(async(domain:string,slug:string)=>{
 if(!publicRendererEnabled())return null;
 const db=getSupabaseAdmin();if(!db)return null;
 const settings=await resolveVerifiedWebsiteDomain(db,domain);if(!settings)return null;
 const result=await publicVisualPage(settings.business_id,slug,"");
 return result?{settings,result}:null;
});
export function visualMetadata(result:NonNullable<Awaited<ReturnType<typeof publicVisualPage>>>,settings:Parameters<typeof tenantCanonicalBase>[0],fallback:string):Metadata{
 const {page,visual,data}=result;
 const title=page.kind==="home"?visual.document.seo.title||data.name:page.seoTitle||page.title;
 const description=page.kind==="home"?visual.document.seo.description||page.description:page.metaDescription||page.description;
 const metadata=tenantMetadata({settings,fallbackBase:fallback,path:page.slug?"/"+page.slug:"/",title,description});
 const hero=page.sections.find(s=>s.visible&&s.type==="hero");
 const photo=hero?.mediaIds[0];
 return {...metadata,title:{absolute:title},openGraph:{...metadata.openGraph,
  ...(photo?{images:[{url:`${platformOrigin()}/api/website-public-media/${visual.businessId}/${visual.revisionId}/${photo}?w=1200`}]}:{})}};
}
export function visualSitemap(visual:PublicVisual){
 return visual.document.pages.filter(p=>publicPageSlug(p.slug)).map(p=>({slug:p.slug,updated_at:visual.createdAt}));
}
