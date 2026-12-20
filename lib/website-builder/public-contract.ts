import {reservedSlugs,validateDocument,type WebsiteDocument} from "./document";
export const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const platformRoutes=new Set(["invoice","estimate","appointment","preview","activate","onboarding","receipt","c","features","pricing","thanksgiving","christmas","mechanical-bull-rental","unsubscribe"]);
export function publicPageSlug(slug:string):boolean{
 return slug===""||(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)&&slug.length<=80&&!reservedSlugs.has(slug)&&!platformRoutes.has(slug));
}
export function publishedDocument(input:{businessId:string;siteId:string;pointer:string;revision:{id:string;business_id:string;site_id:string;document:unknown}|null}):WebsiteDocument|null{
 const r=input.revision;
 return r&&r.id===input.pointer&&r.business_id===input.businessId&&r.site_id===input.siteId&&validateDocument(r.document)?r.document:null;
}
export function publicBookingIdentity(businessId:string,row:{business_id:string;public_slug:string;enabled:boolean}|null):string|null{
 return row?.enabled&&row.business_id===businessId&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.public_slug)?row.public_slug:null;
}
export function publicPagePath(base:string,slug:string):string{
 return base.replace(/\/$/,"")+(slug?"/"+encodeURIComponent(slug):"")||"/";
}
