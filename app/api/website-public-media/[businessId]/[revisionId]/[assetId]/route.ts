import {loadPublicVisual} from "@/lib/website-builder/public-server";
import {uuidPattern} from "@/lib/website-builder/public-contract";
import {cachedPublicImage,imageWidths} from "@/lib/website-builder/public-image";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string;revisionId:string;assetId:string}>}){
 const {businessId,revisionId,assetId}=await params;
 const missing=()=>new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
 if(![businessId,revisionId,assetId].every(id=>uuidPattern.test(id)))return missing();
 const visual=await loadPublicVisual(businessId),db=getSupabaseAdmin();
 if(!visual||visual.revisionId!==revisionId||!db)return missing();
 const {data:ref}=await db.from("website_visual_revision_assets").select("asset_id").eq("business_id",businessId)
  .eq("revision_id",revisionId).eq("asset_id",assetId).maybeSingle();
 if(!ref)return missing();
 const {data:asset}=await db.from("website_visual_assets").select("storage_key").eq("business_id",businessId).eq("id",assetId).maybeSingle();
 if(!asset||!asset.storage_key.startsWith(businessId+"/")||!/\.(jpg|png|webp)$/i.test(asset.storage_key))return missing();
 const width=Number(new URL(request.url).searchParams.get("w")??800);
 if(!(imageWidths as readonly number[]).includes(width))return missing();
 const encoded=await cachedPublicImage(businessId,revisionId,assetId,asset.storage_key,width);
 if(!encoded)return missing();
 return new Response(new Uint8Array(Buffer.from(encoded,"base64")),{headers:{"Content-Type":"image/webp",
  "Cache-Control":"public, max-age=0, must-revalidate","X-Content-Type-Options":"nosniff"}});
}
