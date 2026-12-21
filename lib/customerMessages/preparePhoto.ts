"use client";
import {maxPhotoSourceBytes,maxOutboundMediaBytes} from "./uploadPolicy";

/** Prepare browser-decodable photos before requesting a private upload URL. */
export async function prepareOutboundPhoto(file:File,remainingBytes=maxOutboundMediaBytes):Promise<File>{
 if(file.size<=0||file.size>maxPhotoSourceBytes)throw new Error("Choose a photo smaller than 25 MB.");
 if(remainingBytes<=0)throw new Error("Attachments together must be 5 MB or smaller.");
 if(["image/jpeg","image/png","image/gif"].includes(file.type)&&file.size<=remainingBytes)return file;
 if(file.type==="image/gif")throw new Error("This GIF exceeds the remaining 5 MB attachment limit.");
 if(!["image/jpeg","image/png","image/webp","image/heic","image/heif",""].includes(file.type))throw new Error("Unsupported photo format. Choose a JPG, PNG, or GIF.");
 let image:ImageBitmap|HTMLImageElement;
 try{
  if(typeof createImageBitmap==="function"){
   try{image=await createImageBitmap(file,{imageOrientation:"from-image"});}
   catch{image=await decodeWithImage(file);}
  }else image=await decodeWithImage(file);
 }catch{throw new Error("This browser could not read the photo. Try a JPG or PNG version.");}
 try{
  const width="naturalWidth" in image?image.naturalWidth:image.width,height="naturalHeight" in image?image.naturalHeight:image.height;
  if(!width||!height)throw new Error("This photo could not be prepared.");
  const canvas=document.createElement("canvas"),context=canvas.getContext("2d");
  if(!context)throw new Error("This browser could not prepare the photo.");
  for(const edge of [2048,1600,1200,900,640]){
   const scale=Math.min(1,edge/Math.max(width,height));canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
   context.fillStyle="#fff";context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
   for(const quality of [.85,.7,.55]){
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));
    if(blob?.type==="image/jpeg"&&blob.size<=remainingBytes)return new File([blob],`${file.name.replace(/\.[^.]*$/,"")||"photo"}.jpg`,{type:"image/jpeg"});
   }
  }
  throw new Error("This photo could not fit within the 5 MB attachment limit.");
 }finally{if("close" in image)image.close();}
}
async function decodeWithImage(file:File){
 const url=URL.createObjectURL(file);
 try{return await new Promise<HTMLImageElement>((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src=url;});}
 finally{URL.revokeObjectURL(url);}
}
