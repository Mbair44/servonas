import {publicVisualPage,visualMetadata} from "@/lib/website-builder/public-server";
import {PublicVisualWebsite} from "@/components/PublicVisualWebsite";
import {notFound} from "next/navigation";
import {BusinessWebsite} from "@/components/BusinessWebsite";
import {loadBusinessWebsiteData} from "@/lib/businessWebsite";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {submitWebsiteLeadCapture, submitWebsiteRequest} from "./actions";
import type {Metadata} from "next";
import {hostedTenantRobots,tenantMetadata,tenantCanonicalUrl,publicSeoPlatformUrl} from "@/lib/publicTenantSeo";
import {TenantHomepageSchema} from "@/components/TenantPublicSchema";

export const dynamic="force-dynamic";
export async function generateMetadata({params}:{params:Promise<{siteSlug:string}>}):Promise<Metadata>{
 const {siteSlug}=await params,db=getSupabaseAdmin();if(!db)return {};
 const {data:settings}=await db.from("business_website_settings").select("*").ilike("public_slug",siteSlug).eq("status","published").maybeSingle();
 if(!settings)return {};
 const fallback=`${publicSeoPlatformUrl}/sites/${encodeURIComponent(siteSlug)}`;
 const visual=await publicVisualPage(settings.business_id,"",`/sites/${encodeURIComponent(siteSlug)}`);
 if(visual)return {...visualMetadata(visual,settings,fallback),robots:hostedTenantRobots(settings)};

 const site=await loadBusinessWebsiteData(db,settings);if(!site)return {};
 return {...tenantMetadata({settings,fallbackBase:`${publicSeoPlatformUrl}/sites/${encodeURIComponent(siteSlug)}`,path:"/",title:site.seoTitle||site.name,description:site.seoDescription||site.heroSubheading,index:hostedTenantRobots(settings).index}),icons:site.logoUrl?{icon:[{url:site.logoUrl}],shortcut:site.logoUrl,apple:site.logoUrl}:undefined};
}
export default async function PublicBusinessSite({params}:{params:Promise<{siteSlug:string}>}){
 const {siteSlug}=await params,db=getSupabaseAdmin();if(!db)notFound();
 const {data:settings}=await db.from("business_website_settings").select("*").ilike("public_slug",siteSlug).eq("status","published").maybeSingle();
 if(!settings)notFound();
 const base=`/sites/${encodeURIComponent(siteSlug)}`;
 const visual=await publicVisualPage(settings.business_id,"",base);
 if(visual)return <PublicVisualWebsite result={visual} settings={settings} base={base} fallback={`${publicSeoPlatformUrl}${base}`}/>;

 const site=await loadBusinessWebsiteData(db,settings,{includeExternalReviews:true,cacheExternalReviews:true});if(!site)notFound();
 return <><TenantHomepageSchema business={site} url={tenantCanonicalUrl(settings,"/",`${publicSeoPlatformUrl}/sites/${encodeURIComponent(siteSlug)}`)}/><BusinessWebsite site={site} requestAction={submitWebsiteRequest.bind(null,siteSlug)} leadCaptureAction={submitWebsiteLeadCapture.bind(null,siteSlug)}/></>;
}
