import {loadPublicVisual,visualSitemap} from "@/lib/website-builder/public-server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {publicSitemapXml,sitemapResponse} from "@/lib/locationSitemap";
import {tenantCanonicalBase,publicSeoPlatformUrl} from "@/lib/publicTenantSeo";
import {publicRentalSlug} from "@/lib/publicRental";
import {indexableCategoryPages} from "@/lib/publicCategoryPages";

export async function GET(_:Request,{params}:{params:Promise<{siteSlug:string}>}){const {siteSlug}=await params,db=getSupabaseAdmin();if(!db)return new Response("Not found",{status:404});const {data:website}=await db.from("business_website_settings").select("business_id,public_slug,custom_domain,domain_status").ilike("public_slug",siteSlug).eq("status","published").maybeSingle();if(!website)return new Response("Not found",{status:404});
 const visual=await loadPublicVisual(website.business_id);
 if(visual){
  if(website.domain_status==="connected"&&website.custom_domain)return new Response("Not found",{status:404});
  return sitemapResponse(publicSitemapXml(tenantCanonicalBase(website,`${publicSeoPlatformUrl}/sites/${encodeURIComponent(siteSlug)}`),visualSitemap(visual)));
 }const [locations,categories,promotions,items,recruiting,jobs]=await Promise.all([db.from("business_location_pages").select("slug,updated_at").eq("business_id",website.business_id).eq("status","published"),db.from("category_website_pages").select("category_id,slug,updated_at").eq("business_id",website.business_id).eq("status","published"),db.from("promotions").select("slug,updated_at").eq("business_id",website.business_id).eq("status","active").eq("landing_page_enabled",true),db.from("inventory_items").select("id,name,category_id,updated_at").eq("business_id",website.business_id).eq("active",true),db.from("business_recruiting_settings").select("careers_enabled").eq("business_id",website.business_id).maybeSingle(),db.from("job_postings").select("slug,updated_at").eq("business_id",website.business_id).eq("status","published")]);const careers=recruiting.data?.careers_enabled?[{slug:"careers",updated_at:null},...(jobs.data??[]).map(job=>({slug:`careers/${job.slug}`,updated_at:job.updated_at??null}))]:[];const base=tenantCanonicalBase(website,`${publicSeoPlatformUrl}/sites/${encodeURIComponent(siteSlug)}`);return sitemapResponse(publicSitemapXml(base,[...(locations.data??[]),...indexableCategoryPages(categories.data??[],items.data??[]),...(promotions.data??[]),...(items.data??[]).map(item=>({slug:`rentals/${publicRentalSlug(item)}`,updated_at:item.updated_at??null})),...careers]));}
