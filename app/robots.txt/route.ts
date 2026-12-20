import {requestHostname} from "@/lib/requestHost";
import {resolveVerifiedWebsiteDomain} from "@/lib/businessWebsite";
import {loadPublicVisual,publicRendererEnabled} from "@/lib/website-builder/public-server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";

export async function GET(request:Request){
 const url=new URL(request.url),host=requestHostname(request.headers,url.hostname),platformHost=new URL(process.env.NEXT_PUBLIC_APP_URL||"https://servonas.com").hostname.toLowerCase(),db=getSupabaseAdmin();
 if(host)url.hostname=host;
 const lines=["User-agent: *","Disallow: /app/","Disallow: /api/","Disallow: /manage-booking/","Disallow: /invoice/"];
 if(db&&publicRendererEnabled()&&host!==platformHost&&host!==`www.${platformHost}`){
  const binding=await resolveVerifiedWebsiteDomain(db,host);
  if(binding&&await loadPublicVisual(binding.business_id)){
   lines.push("Disallow: /booking","Disallow: /book/","Disallow: /checkout",`Sitemap: ${url.origin}/sitemap.xml`);
   return new Response(lines.join("\n")+"\n",{headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"}});
  }
 }
 if(db&&host!==platformHost&&host!==`www.${platformHost}`){
  const normalized=host.replace(/^www\./,""),{data:website}=await db.from("business_website_settings").select("business_id").or(`custom_domain.ilike.${normalized},custom_domain.ilike.www.${normalized}`).eq("status","published").maybeSingle();
  if(website){lines.push("Disallow: /booking","Disallow: /privacy","Disallow: /terms",`Sitemap: ${url.origin}/sitemap.xml`);return new Response(`${lines.join("\n")}\n`,{headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"public, max-age=300, s-maxage=300"}});}
 }
 lines.push(`Sitemap: ${url.origin}/sitemap.xml`);return new Response(`${lines.join("\n")}\n`,{headers:{"Content-Type":"text/plain; charset=utf-8"}});
}
