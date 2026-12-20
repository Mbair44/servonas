import {editorContext,visualMediaBucket} from "@/lib/website-builder/editor-data";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";

export const dynamic="force-dynamic";
export async function GET(_request:Request,{params}:{params:Promise<{businessSlug:string;assetId:string}>}){
 const {businessSlug,assetId}=await params;
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(assetId))
  return new Response(null,{status:404});
 try{
  const ctx=await editorContext(businessSlug);
  const {data,error}=await ctx.supabase.from("website_visual_assets").select("storage_key")
   .eq("business_id",ctx.business.id).eq("id",assetId).maybeSingle();
  if(error||!data||!data.storage_key.startsWith(ctx.business.id+"/")||! /\.(jpg|png|webp)$/i.test(data.storage_key))return new Response(null,{status:404});
  const admin=getSupabaseAdmin();
  if(!admin)return new Response(null,{status:503});
  const {data:blob,error:downloadError}=await admin.storage.from(visualMediaBucket).download(data.storage_key);
  if(downloadError||!blob)return new Response(null,{status:404});
  const ext=data.storage_key.split(".").at(-1)?.toLowerCase();
  const type=ext==="jpg"?"image/jpeg":ext==="png"?"image/png":"image/webp";
  return new Response(blob,{headers:{"Content-Type":type,"Cache-Control":"private, max-age=60","X-Content-Type-Options":"nosniff"}});
 }catch{return new Response(null,{status:403});}
}
