import {layouts,templates,type SectionType,type TemplateId} from "./registry";
import {reservedSlugs,type Page,type Section,type WebsiteDocument} from "./document";

export const newId=()=>crypto.randomUUID();
export function newSection(type:SectionType):Section{
 return {id:newId(),type,visible:true,layout:layouts[type][0],responsive:"stack",mediaIds:[],inventoryIds:[],
  heading:({hero:"Welcome",gallery:"Gallery",inventory:"Rental collection",service_areas:"Service areas",reviews:"Customer reviews",
   faq:"Frequently asked questions",cta:"Get in touch",contact:"Contact",footer:"",rich_text:"About us"})[type],
  body:"",links:type==="cta"||type==="hero"?[{kind:"booking"}]:[],blocks:[],faqs:[]};
}
export function move<T>(items:readonly T[],index:number,delta:number):T[]{
 const next=[...items],to=index+delta;
 if(index<0||to<0||to>=next.length)return next;
 [next[index],next[to]]=[next[to],next[index]];return next;
}
export function validPageSlug(slug:string,pages:readonly Page[],id?:string){
 return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)&&slug.length<=80&&!reservedSlugs.has(slug)&&!pages.some(p=>p.id!==id&&p.slug===slug);
}
export function syncNavigation(doc:WebsiteDocument):WebsiteDocument{
 const external=doc.navigation.filter(n=>n.destination.kind!=="page");
 return {...doc,navigation:[...doc.pages.filter(p=>p.kind!=="home"&&p.inNavigation).map(p=>({
  label:p.title.slice(0,80),destination:{kind:"page" as const,pageId:p.id}})),...external]};
}
export function switchTemplate(doc:WebsiteDocument,template:TemplateId):WebsiteDocument{
 const old=templates[doc.template].tokens;
 const usesDefaults=(["primary","secondary","background","font"] as const).every(key=>doc.tokens[key]===old[key]);
 return {...doc,template,tokens:usesDefaults?{...templates[template].tokens}:doc.tokens};
}
export function colorContrast(a:string,b:string){
 const lum=(hex:string)=>{
  if(!/^#[0-9a-f]{6}$/i.test(hex))return 0;
  const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return c[0]*.2126+c[1]*.7152+c[2]*.0722;
 };
 const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}

export function removePageReferences(doc:WebsiteDocument,id:string):WebsiteDocument{
 const next={...doc,pages:doc.pages.filter(p=>p.id!==id).map(p=>({...p,sections:p.sections.map(s=>({
  ...s,links:s.links.filter(l=>l.kind!=="page"||l.pageId!==id)
 }))}))};
 return syncNavigation(next);
}
