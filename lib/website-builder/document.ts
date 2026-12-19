import {isTemplateId, layouts, sectionTypes, type DesignTokens, type SectionType, type TemplateId} from "./registry";
export type Destination = {kind:"page";pageId:string}|{kind:"booking"}|{kind:"external";url:string};
export type RichBlock = {type:"paragraph"|"heading"|"bullet";text:string};
export type Section = {id:string;type:SectionType;visible:boolean;layout:string;
 responsive:"stack"|"auto";mediaIds:string[];inventoryIds:string[];heading:string;body:string;
 links:Destination[];blocks:RichBlock[]; faqs:{question:string;answer:string}[]};
export type Page = {id:string;kind:"home"|"about"|"contact"|"faq"|"custom";slug:string;
 title:string;description:string;inNavigation:boolean;sections:Section[]};
export type WebsiteDocument = {schemaVersion:1;template:TemplateId;templateVersion:1;tokens:DesignTokens;
 header:{logoAssetId:string|null;layout:"inline"|"compact"};seo:{title:string;description:string};
 navigation:{label:string;destination:Destination}[];pages:Page[]};
export const reservedSlugs = new Set(["booking","book","checkout","auth","api","admin","app","login","logout","signup","setup","sites","privacy","terms","success","cancel","offer","upsell","manage-booking","rentals","careers","giveaways","sitemap","robots"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const record = (v:unknown):v is Record<string,unknown> => !!v && typeof v==="object" && !Array.isArray(v);
const keys = (v:Record<string,unknown>, allowed:string[]) => Object.keys(v).every(k=>allowed.includes(k));
const str = (v:unknown,max:number):v is string => typeof v==="string" && v.length<=max && !/[\u0000-\u001f<>]/.test(v);
export function safeExternalUrl(value:unknown):boolean {
 if(typeof value!=="string" || value.length>2048 ||
 !/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}(?:[/?#][^\s\\<>]*)?$/i.test(value)) return false;
 try {const u=new URL(value);return u.protocol==="https:" && !!u.hostname && !u.username && !u.password && u.hostname!=="servonas.com" && !u.hostname.endsWith(".servonas.com");} catch{return false;}
}
export function validateDocument(value:unknown):value is WebsiteDocument {
 if(!record(value)||!keys(value,["schemaVersion","template","templateVersion","tokens","header","seo","navigation","pages"]) ||
 value.schemaVersion!==1||value.templateVersion!==1||!isTemplateId(value.template)||!record(value.tokens)) return false;
 if(!record(value.header)||!keys(value.header,["logoAssetId","layout"])||
 !["inline","compact"].includes(String(value.header.layout))||
 !(value.header.logoAssetId===null || typeof value.header.logoAssetId==="string" && uuid.test(value.header.logoAssetId))||
 !record(value.seo)||!keys(value.seo,["title","description"])||!str(value.seo.title,180)||!str(value.seo.description,500))return false;
 const t=value.tokens;
 if(!keys(t,["primary","secondary","background","font"]) ||
 !["primary","secondary","background"].every(k=>typeof t[k]==="string" && /^#[0-9a-f]{6}$/i.test(t[k] as string)) ||
 !["sans","serif","rounded"].includes(String(t.font))) return false;
 if(!Array.isArray(value.pages)||!value.pages.length||value.pages.length>100||!Array.isArray(value.navigation)||value.navigation.length>30) return false;
 const pages=value.pages; const ids=new Set<string>(), slugs=new Set<string>(), sectionIds=new Set<string>();
 let homes=0;
 for(const p of pages){
  if(!record(p)||!keys(p,["id","kind","slug","title","description","inNavigation","sections"])||
   typeof p.id!=="string"||!uuid.test(p.id)||ids.has(p.id)||typeof p.slug!=="string"||
   !["home","about","contact","faq","custom"].includes(String(p.kind))||
   (p.kind==="home" ? p.slug!=="" : !slug.test(p.slug)||p.slug.length>80||reservedSlugs.has(p.slug))||
   slugs.has(p.slug)||!str(p.title,180)||!str(p.description,500)||typeof p.inNavigation!=="boolean"||
   !Array.isArray(p.sections)||p.sections.length>100) return false;
  ids.add(p.id);slugs.add(p.slug);if(p.kind==="home") homes++;
 }
 if(homes!==1)return false;
 const dest=(d:unknown):boolean=>record(d) && (
  d.kind==="page" && keys(d,["kind","pageId"]) && typeof d.pageId==="string" && ids.has(d.pageId) ||
  d.kind==="booking" && keys(d,["kind"]) ||
  d.kind==="external" && keys(d,["kind","url"]) && safeExternalUrl(d.url));
 for(const n of value.navigation) if(!record(n)||!keys(n,["label","destination"])||!str(n.label,80)||!dest(n.destination))return false;
 for(const p of pages){
  for(const s of p.sections){
   if(!record(s)||!keys(s,["id","type","visible","layout","responsive","mediaIds","inventoryIds","heading","body","links","blocks","faqs"])||
    typeof s.id!=="string"||!uuid.test(s.id)||sectionIds.has(s.id)||!sectionTypes.includes(s.type as SectionType)||
    typeof s.visible!=="boolean"||!(layouts[s.type as SectionType] as readonly unknown[]).includes(s.layout)||
    !["stack","auto"].includes(String(s.responsive))||!str(s.heading,180)||!str(s.body,4000)||
    !Array.isArray(s.mediaIds)||s.mediaIds.length>100||!s.mediaIds.every(id=>typeof id==="string"&&uuid.test(id))||
    !Array.isArray(s.inventoryIds)||s.inventoryIds.length>200||
    !s.inventoryIds.every(id=>typeof id==="string"&&uuid.test(id))||(s.type!=="inventory"&&s.inventoryIds.length>0)||
    !Array.isArray(s.links)||s.links.length>30||!s.links.every(dest)||
    !Array.isArray(s.blocks)||s.blocks.length>200||!s.blocks.every(b=>record(b)&&keys(b,["type","text"])&&["paragraph","heading","bullet"].includes(String(b.type))&&str(b.text,4000))||
    !Array.isArray(s.faqs)||s.faqs.length>100||!s.faqs.every(f=>record(f)&&keys(f,["question","answer"])&&str(f.question,500)&&str(f.answer,4000)))return false;
   sectionIds.add(s.id);
  }
 }
 return true;
}
export function documentMediaIds(doc:WebsiteDocument):string[] {
 return [...new Set([...(doc.header.logoAssetId?[doc.header.logoAssetId]:[]),...doc.pages.flatMap(p=>p.sections.flatMap(s=>s.mediaIds))])];
}

// Future versions add explicit, tested migrations here. Unknown versions fail closed.
export function upgradeDocument(value:unknown):WebsiteDocument {
 if(validateDocument(value)) return value;
 throw new Error("Unsupported or invalid website document version");
}
