import {templates, isTemplateId, type Plan, type TemplateId} from "./registry";
import {evaluateCapability, type EntitlementRecord} from "../entitlements/evaluate";
export const revisionRetention:Record<Plan,number> = {starter:5,growth:25,scale:100};
// Pilot, Internal/Test and Legacy require an explicit owner-approved mapping.
export function mayPublishTemplate(row:EntitlementRecord|null, template:unknown, at = new Date()):boolean {
 if(!isTemplateId(template) || !row || !evaluateCapability(row,"website_builder",at).allowed) return false;
 const key = row.entitlement_key;
 return (key==="starter"||key==="growth"||key==="scale") && templates[template].plans.includes(key);
}
export function rendererFor(site:{renderer:string; publishedRevisionId:string|null}|null):"legacy"|"builder" {
 return site?.renderer==="builder" && site.publishedRevisionId ? "builder" : "legacy";
}
export function bookingDestination(trusted:{businessId:string; bookingBusinessId:string; publicSlug:string; enabled:boolean}, requestedBusinessId:string):string|null {
 if(!trusted.enabled || trusted.businessId!==requestedBusinessId || trusted.bookingBusinessId!==trusted.businessId ||
 !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trusted.publicSlug)) return null;
 return "/book/"+encodeURIComponent(trusted.publicSlug);
}
export function eligibleAssetIds(ids:readonly string[], owned:ReadonlySet<string>):boolean {
 return ids.every(id=>owned.has(id));
}
export type {TemplateId};

// Activation is deliberately not wired to public routes in Phase 3A.
export function rendererTransition(input:{
 role:string;action:"activate"|"restore_legacy";explicitConsent:boolean;hasPublishedRevision:boolean;
}):"legacy"|"builder"|null {
 if(!input.explicitConsent) return null;
 if(input.action==="activate") return input.role==="owner" && input.hasPublishedRevision ? "builder" : null;
 return input.role==="owner" || input.role==="admin" ? "legacy" : null;
}

// Future renderers must supply records queried for the trusted website business.
export function websiteInventory<T extends {id:string;businessId:string;active:boolean}>(
 businessId:string, selected:readonly string[], records:readonly T[],
):T[] {
 const ids=new Set(selected);
 return records.filter(item=>item.businessId===businessId && item.active && (!ids.size || ids.has(item.id)));
}
