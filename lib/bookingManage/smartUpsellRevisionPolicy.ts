/** Explicit rollout remains disabled until the coordinated release is approved. */
export function smartUpsellRevisionCheckoutEnabled(env:Record<string,string|undefined>=process.env){
 return env.JIRA136_SMART_UPSELL_REVISION_ENABLED==="true";
}
