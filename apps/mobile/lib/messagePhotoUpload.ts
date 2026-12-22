// Expo ImagePicker's base64 option returns JPEG data on iOS, including HEIC and PNG sources.
// Upload an ArrayBuffer to avoid React Native's multipart Blob encoding.
const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export const maxMessagePhotoBytes=5*1024*1024;
export function decodeMessagePhoto(base64:string|null|undefined):ArrayBuffer{
 if(!base64||base64.length%4!==0||base64.length>Math.ceil(maxMessagePhotoBytes/3)*4)
  throw Error("The photo could not be prepared within 5 MB. Choose a smaller photo.");
 const padding=base64.endsWith("==")?2:base64.endsWith("=")?1:0;
 const size=base64.length/4*3-padding;
 if(size<4||size>maxMessagePhotoBytes)throw Error("Choose a photo under 5 MB.");
 const bytes=new Uint8Array(size);
 let offset=0;
 for(let i=0;i<base64.length;i+=4){
  const a=alphabet.indexOf(base64[i]),b=alphabet.indexOf(base64[i+1]);
  const c=base64[i+2]==="="?0:alphabet.indexOf(base64[i+2]);
  const d=base64[i+3]==="="?0:alphabet.indexOf(base64[i+3]);
  if(a<0||b<0||c<0||d<0||(base64[i+2]==="="&&(i!==base64.length-4||base64[i+3]!=="="))||
   (base64[i+3]==="="&&i!==base64.length-4))throw Error("The photo could not be decoded. Select it again.");
  const bits=(a<<18)|(b<<12)|(c<<6)|d;
  if(offset<size)bytes[offset++]=(bits>>16)&255;
  if(offset<size)bytes[offset++]=(bits>>8)&255;
  if(offset<size)bytes[offset++]=bits&255;
 }
 if(bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[size-2]!==255||bytes[size-1]!==217)
  throw Error("This photo could not be converted to JPEG. Select another photo.");
 return bytes.buffer;
}
export function nextPhotoOrdinal(used:number[]):number{
 for(let n=0;n<10;n++)if(!used.includes(n))return n;
 throw Error("You can attach up to 10 photos.");
}
export function messagePhotoFits(sizes:number[],next:number):boolean{
 return Number.isSafeInteger(next)&&next>0&&sizes.reduce((a,b)=>a+b,0)+next<=maxMessagePhotoBytes;
}

export function messageBytesFit(sizes:number[],body:string):boolean{
 let length=0;
 for(const ch of body){const cp=ch.codePointAt(0)!;length+=cp<=0x7f?1:cp<=0x7ff?2:cp<=0xffff?3:4;}
 return sizes.reduce((a,b)=>a+b,0)+length<=maxMessagePhotoBytes;
}
