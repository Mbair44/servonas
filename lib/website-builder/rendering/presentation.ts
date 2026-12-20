import type {WebsiteDocument, Destination, Page} from "../document";
import {safeExternalUrl, validateDocument} from "../document";
import type {TemplateId} from "../registry";

export type WebsiteImage = {id:string;businessId:string;src:string;srcSet?:string;alt:string;width:number;height:number};
export type RentalPresentation = {id:string;businessId:string;active:boolean;name:string;description:string;imageId:string|null;priceCents:number|null;category?:string;categoryId?:string|null};
export type WebsitePresentation = {
 businessId:string;name:string;phone:string|null;email:string|null;
 images:readonly WebsiteImage[];inventory:readonly RentalPresentation[];
 areas:readonly {businessId:string;name:string}[];
 reviews:readonly {businessId:string;author:string;quote:string;rating:number}[];
 booking:{businessId:string;publicSlug:string;enabled:boolean}|null;
};
export type RenderContext = {
 document:WebsiteDocument;page:Page;data:WebsitePresentation;
 pageHref:(page:Page)=>string;bookingHref:string|null;
 image:(id:string|null)=>WebsiteImage|undefined;
 inventory:(ids:readonly string[],categoryIds?:readonly string[])=>RentalPresentation[];
 href:(destination:Destination)=>string|null;
};
const imageSource = (src:string) => /^\/(?!\/)[^\s\\]*$/.test(src) || /^https:\/\/[^\s\\]+$/.test(src);
export function createRenderContext(input:{
 document:unknown;data:WebsitePresentation;pageSlug:string;pageHref:(page:Page)=>string;bookingHref?:string|null;
}):RenderContext|null {
 if(!validateDocument(input.document)) return null;
 const document=input.document;
 const page=document.pages.find(p=>p.slug===input.pageSlug);
 if(!page) return null;
 const data=input.data;
 const booking=data.booking;
 const bookingHref=booking?.enabled && booking.businessId===data.businessId &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(booking.publicSlug) ? (input.bookingHref===undefined?"/book/"+encodeURIComponent(booking.publicSlug):input.bookingHref) : null;
 const images=new Map(data.images.filter(i=>i.businessId===data.businessId&&imageSource(i.src)&&
  (!i.srcSet || i.srcSet.split(",").every(part=>imageSource(part.trim().split(/\s+/)[0])))).map(i=>[i.id,i]));
 const pages=new Map(document.pages.map(p=>[p.id,p]));
 return {document,page,data,pageHref:input.pageHref,bookingHref,
  image:id=>id?images.get(id):undefined,
  inventory:(ids,categoryIds=[])=>{
   const owned=data.inventory.filter(item=>item.businessId===data.businessId&&item.active);
   if(!ids.length&&!categoryIds.length)return owned;
   const byId=new Map(owned.map(i=>[i.id,i]));
   return [...ids.flatMap(id=>byId.has(id)?[byId.get(id)!]:[]),
    ...owned.filter(i=>!!i.categoryId&&categoryIds.includes(i.categoryId)&&!ids.includes(i.id))];
  },
  href:destination=>{
   if(destination.kind==="booking") return bookingHref;
   if(destination.kind==="external") return safeExternalUrl(destination.url)?destination.url:null;
   const target=pages.get(destination.pageId);
   return target?input.pageHref(target):null;
  },
 };
}
export type TemplateName = Extract<TemplateId,`wb_${string}`>;
