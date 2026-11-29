import type {Metadata} from "next";
import type {SupabaseClient} from "@supabase/supabase-js";
import {tenantMetadata} from "@/lib/publicTenantSeo";

export type PublicCareer={id:string;slug:string;title:string;location:string;employment_type:string;compensation_text:string|null;description:string;qualifications:string};
export type PublicCareersTenant={businessId:string;businessName:string;primaryColor:string;secondaryColor:string;logoUrl:string|null;careersEnabled:boolean;showHeader:boolean;showFooter:boolean;siteSlug:string;customDomain:string|null};

export async function loadPublicCareersTenant(db:SupabaseClient,input:{siteSlug?:string;domain?:string}){
 const websiteQuery=input.domain?db.from("business_website_settings").select("business_id,public_slug,custom_domain,domain_status,primary_color,secondary_color,status").or(`custom_domain.ilike.${input.domain},custom_domain.ilike.www.${input.domain}`).eq("status","published").maybeSingle():db.from("business_website_settings").select("business_id,public_slug,custom_domain,domain_status,primary_color,secondary_color,status").ilike("public_slug",input.siteSlug!).eq("status","published").maybeSingle();
 const {data:website}=await websiteQuery;if(!website)return null;
 const [{data:settings},{data:business},{data:booking}]=await Promise.all([db.from("business_recruiting_settings").select("careers_enabled,show_careers_nav_link,show_careers_footer_link").eq("business_id",website.business_id).maybeSingle(),db.from("businesses").select("name,primary_color").eq("id",website.business_id).maybeSingle(),db.from("booking_settings").select("logo_path,logo_url").eq("business_id",website.business_id).maybeSingle()]);
 if(!settings?.careers_enabled||!business)return null;
 let signedLogoUrl:string|null=null;
 if(booking?.logo_path){
  const {data,error}=await db.storage.from("booking-branding").createSignedUrl(booking.logo_path,3600);
  if(!error)signedLogoUrl=data?.signedUrl??null;
 }
 return {businessId:website.business_id,businessName:business.name,primaryColor:website.primary_color??business.primary_color??"#1769f5",secondaryColor:website.secondary_color??"#0b1733",logoUrl:signedLogoUrl??booking?.logo_url??null,careersEnabled:true,showHeader:settings.show_careers_nav_link===true,showFooter:settings.show_careers_footer_link===true,siteSlug:website.public_slug,customDomain:website.domain_status==="connected"?website.custom_domain:null} satisfies PublicCareersTenant;
}

export async function publishedCareers(db:SupabaseClient,businessId:string){const {data}=await db.from("job_postings").select("id,slug,title,location,employment_type,compensation_text,description,qualifications").eq("business_id",businessId).eq("status","published").order("published_at",{ascending:false});return(data??[]) as PublicCareer[];}
export const careerLabel=(value:string)=>value.replaceAll("_"," ").replace(/\b\w/g,char=>char.toUpperCase());

export function careersMetadata(input:{tenant:PublicCareersTenant;fallbackBase:string;path:string;title:string;description:string;index?:boolean}):Metadata{
 const metadata=tenantMetadata({settings:input.tenant.customDomain?{custom_domain:input.tenant.customDomain,domain_status:"connected"}:{public_slug:input.tenant.siteSlug},fallbackBase:input.fallbackBase,path:input.path,title:input.title,description:input.description,index:input.index});
 return input.tenant.logoUrl?{...metadata,icons:{icon:[{url:input.tenant.logoUrl}],shortcut:input.tenant.logoUrl,apple:input.tenant.logoUrl}}:metadata;
}
