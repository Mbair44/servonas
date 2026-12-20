import type {WebsiteDocument, Page} from "../document";

// The caller supplies the canonical URL after resolving the tenant's verified domain.
export function websiteMetadata(document:WebsiteDocument,page:Page,canonicalUrl:string) {
 const title=page.kind==="home" ? document.seo.title||page.seoTitle||page.title : page.seoTitle||page.title;
 const description=page.kind==="home" ? document.seo.description||page.metaDescription||page.description : page.metaDescription||page.description;
 return {title,description,canonicalUrl,openGraph:{title,description,url:canonicalUrl,type:"website" as const}};
}
