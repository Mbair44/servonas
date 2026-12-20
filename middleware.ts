import {requestHostname} from "@/lib/requestHost";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {platformLabelFromHost} from "@/lib/platformSubdomain";
import { isBlockedCustomDomainProbePath } from "@/lib/customDomainProbePaths";

const publicMetadataPaths=new Set(["/favicon.ico","/apple-touch-icon.png","/icon.svg","/manifest.json","/manifest.webmanifest","/robots.txt","/sitemap.xml"]);
const publicAssetExtension=/\.(?:avif|bmp|css|eot|gif|ico|jpe?g|js|json|map|png|svg|ttf|webmanifest|webp|woff2?)$/i;
const shouldUseBarePublicShell=(path:string)=>path.startsWith("/book/")||path==="/booking"||path.startsWith("/booking/")||path.startsWith("/manage-booking/")||path.startsWith("/offer/")||path.startsWith("/upsell/")||path.startsWith("/sites/");

export async function middleware(request:NextRequest){
 const path=request.nextUrl.pathname;
 // Static files and browser metadata must never trigger tenant routing or an
 // authentication lookup. This is intentionally evaluated before hostname
 // handling so custom-domain icons and images are served as files too.
 if(path.startsWith("/_next/")||publicMetadataPaths.has(path)||publicAssetExtension.test(path))return NextResponse.next();
 // Appointment links contain a bearer token. Keep it out of analytics and
 // referrer headers, including on custom domains.
 if(path.startsWith("/appointment/")){
  const headers=new Headers(request.headers);
  headers.set("x-servonas-public-shell","bare");
  headers.set("x-servonas-private-appointment","true");
  const response=NextResponse.next({request:{headers}});
  response.headers.set("Referrer-Policy","no-referrer");
  response.headers.set("Cache-Control","private, no-store");
  response.headers.set("X-Robots-Tag","noindex, nofollow");
  return response;
 }
 const hostname=requestHostname(request.headers,request.nextUrl.hostname),productionHost=(process.env.NEXT_PUBLIC_APP_URL?new URL(process.env.NEXT_PUBLIC_APP_URL).hostname:"servonas.com").toLowerCase();
 if(!hostname)return new NextResponse(null,{status:400});
 const platformHosts=new Set([productionHost,`www.${productionHost}`,"localhost","127.0.0.1",process.env.VERCEL_URL?.toLowerCase()].filter(Boolean));
 if(!platformHosts.has(hostname)&&!hostname.endsWith(".vercel.app")){
  if(hostname.endsWith(".servonas.com")&&
   (process.env.SERVONAS_SUBDOMAINS_ENABLED!=="true"||!platformLabelFromHost(hostname)))
   return new NextResponse(null,{status:404});
  if(path.startsWith("/invoice/")||path.startsWith("/estimate/")) return NextResponse.next();
  if(isBlockedCustomDomainProbePath(path)){
   console.info("Blocked custom-domain probe path",{hostname,path});
   return new NextResponse(null,{status:404});
  }
  const destination=request.nextUrl.clone();
  const bareShellHeaders=new Headers(request.headers);
  // Every custom-domain request is tenant-facing, including promotion paths
  // such as /50-off, so it must never inherit the Servonas marketing shell.
  bareShellHeaders.set("x-servonas-public-shell","bare");
  destination.pathname=
   path==="/mechanical-bull-rental"
    ?`/sites/domain/${encodeURIComponent(hostname)}/mechanical-bull-rental`
    :path==="/booking"
     ?`/sites/domain/${encodeURIComponent(hostname)}/booking`
      :path==="/booking/checkout"
      ?`/sites/domain/${encodeURIComponent(hostname)}/booking/checkout`
      :`/sites/domain/${encodeURIComponent(hostname)}${path}`;
  return NextResponse.rewrite(destination,{request:{headers:bareShellHeaders}});
 }
 const requestHeaders=new Headers(request.headers);
 requestHeaders.delete("x-servonas-onboarding-shell");
 if(path==="/signup"||path==="/login"||path==="/setup"||path.startsWith("/setup/"))
  requestHeaders.set("x-servonas-onboarding-shell","true");
 if(shouldUseBarePublicShell(path))requestHeaders.set("x-servonas-public-shell","bare");
 let response=NextResponse.next({request:{headers:requestHeaders}});
 if(path.startsWith("/book/")&&request.nextUrl.searchParams.has("wb")){
  response.headers.set("Referrer-Policy","no-referrer");
  response.headers.set("Cache-Control","private, no-store");
  response.headers.set("X-Robots-Tag","noindex, nofollow");
 }
 if(!(path.startsWith("/app")||path.startsWith("/tech")))return response;
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 if(!url||!key) return response;
 const supabase=createServerClient(url,key,{cookies:{getAll:()=>request.cookies.getAll(),setAll:(items: { name: string; value: string; options: CookieOptions }[])=>{items.forEach(({name,value})=>request.cookies.set(name,value));response=NextResponse.next({request});items.forEach(({name,value,options})=>response.cookies.set(name,value,options));}}});
 const {data:{user}}=await supabase.auth.getUser();
 if((path.startsWith("/app")||path.startsWith("/tech"))&&!user){const login=request.nextUrl.clone();login.pathname="/login";login.searchParams.set("next",path);return NextResponse.redirect(login);}
 return response;
}
export const config={matcher:["/((?!api(?:/|$)|_next(?:/|$)|favicon\\.ico$|apple-touch-icon\\.png$|icon\\.svg$|manifest(?:\\.json|\\.webmanifest)$|robots\\.txt$|sitemap\\.xml$|.*\\.(?:avif|bmp|css|eot|gif|ico|jpe?g|js|json|map|png|svg|ttf|webmanifest|webp|woff2?)$).*)"]};
