import {publicVisualPage,visualMetadata,verifiedVisualDomain} from "@/lib/website-builder/public-server";
import {PublicVisualWebsite} from "@/components/PublicVisualWebsite";
import {notFound} from "next/navigation";
import {BusinessWebsite} from "@/components/BusinessWebsite";
import {TemporarySiteUnavailable} from "@/components/TemporarySiteUnavailable";
import {loadPublishedBusinessWebsiteByDomain} from "@/lib/businessWebsite";
import {normalizeWebsiteDomain} from "@/lib/website";
import {submitWebsiteLeadCapture, submitWebsiteRequest} from "../../[siteSlug]/actions";
import type {Metadata} from "next";
import {tenantMetadata} from "@/lib/publicTenantSeo";
import {TenantHomepageSchema} from "@/components/TenantPublicSchema";

export const dynamic="force-dynamic";
export async function generateMetadata({params}:{params:Promise<{domain:string}>}):Promise<Metadata>{
 const raw=decodeURIComponent((await params).domain),domain=normalizeWebsiteDomain(raw);
 if(!domain)return {};
 const early=await verifiedVisualDomain(domain,"");
 if(early)return visualMetadata(early.result,early.settings,`https://${domain}`);
 const record=await loadPublishedBusinessWebsiteByDomain(domain,"/sites/domain/[domain]");
 if(record.kind!=="ok")return {};
 const visual=await publicVisualPage(record.settings.business_id,"","");
 if(visual)return visualMetadata(visual,record.settings,`https://${domain}`);
 const {site}=record;
 return {...tenantMetadata({settings:record.settings,fallbackBase:`https://${domain}`,path:"/",title:site.seoTitle||site.name,description:site.seoDescription||site.heroSubheading}),icons:site.logoUrl?{icon:[{url:site.logoUrl}],shortcut:site.logoUrl,apple:site.logoUrl}:undefined};
}
export default async function CustomDomainBusinessSite({params}:{params:Promise<{domain:string}>}){
 const raw=decodeURIComponent((await params).domain),domain=normalizeWebsiteDomain(raw);
 if(!domain)notFound();
 const early=await verifiedVisualDomain(domain,"");
 if(early)return <PublicVisualWebsite result={early.result} settings={early.settings} base="" fallback={`https://${domain}`}/>;
 const record=await loadPublishedBusinessWebsiteByDomain(domain,"/sites/domain/[domain]");
 if(record.kind==="not_found")notFound();
 if(record.kind==="unavailable")return <TemporarySiteUnavailable domain={domain}/>;
 const {settings,site}=record;
 const visual=await publicVisualPage(settings.business_id,"","");
 if(visual)return <PublicVisualWebsite result={visual} settings={settings} base="" fallback={`https://${domain}`}/>;

 return <><TenantHomepageSchema business={site} url={`https://${domain}`}/><BusinessWebsite site={site} requestAction={submitWebsiteRequest.bind(null,settings.public_slug)} leadCaptureAction={submitWebsiteLeadCapture.bind(null,settings.public_slug)}/></>;
}
