import {WebsiteTemplate} from "@/lib/website-builder/rendering/WebsiteTemplate";
import {publicVisualPage} from "@/lib/website-builder/public-server";
import {tenantCanonicalUrl,type TenantSeoSettings} from "@/lib/publicTenantSeo";
import "@/components/website-editor/preview.css";

export async function PublicVisualWebsite({result,settings,base,fallback}:{result:NonNullable<Awaited<ReturnType<typeof publicVisualPage>>>;settings:TenantSeoSettings;base:string;fallback:string}){
 const {page,data,ctx}=result;
 const url=tenantCanonicalUrl(settings,page.slug?"/"+page.slug:"/",fallback);
 const schema={"@context":"https://schema.org","@type":"WebPage",name:page.seoTitle||page.title,url,
  isPartOf:{"@type":"WebSite",name:data.name,url:tenantCanonicalUrl(settings,"/",fallback)}};
 return <><script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(schema).replace(/</g,"\\u003c")}}/>
  <div className="wt-public-container"><WebsiteTemplate ctx={ctx}/></div></>;
}
