import "server-only";
import {unstable_cache} from "next/cache";
import sharp from "sharp";
import {getSupabaseAdmin} from "../supabaseAdmin";
import {websiteTag} from "./public-server";
export const imageWidths=[480,800,1200] as const;
export function cachedPublicImage(b:string,revision:string,asset:string,key:string,width:number){
 return unstable_cache(async()=>{
  const db=getSupabaseAdmin();if(!db)return null;
  const {data,error}=await db.storage.from("website-visual-media").download(key);
  if(error||!data||data.size>8*1024*1024)return null;
  try{
   const image=await sharp(Buffer.from(await data.arrayBuffer()),{limitInputPixels:40_000_000})
    .rotate().resize({width,withoutEnlargement:true}).webp({quality:78}).toBuffer();
   return image.toString("base64");
  }catch{return null;}
 },["website-visual-image",b,revision,asset,width.toString()],{tags:[websiteTag(b)],revalidate:3600})();
}
