/** Eligibility responses belong to the exact cart and rental period requested. */
export function accessoryEligibilityReady(resolvedKey:string|null, currentKey:string|null):boolean {
 return currentKey!==null && resolvedKey===currentKey;
}

/** All checkout entry points use the same resolution requirement. */
export function hasUnresolvedAccessories(addons:readonly string[],banners:readonly string[]):boolean {
 return addons.length>0||banners.length>0;
}

export function checkoutNavigationAllowed(input:{
 hydrated:boolean; eligibilityReady:boolean; unresolvedAddons:readonly string[]; unresolvedBanners:readonly string[];
}):boolean {
 return input.hydrated&&input.eligibilityReady&&!hasUnresolvedAccessories(input.unresolvedAddons,input.unresolvedBanners);
}

/** A changed saved cart with shared rentals or packages needs explicit review. */
export function checkoutCartsOverlap(savedKey:string,currentKey:string):boolean {
 try {
  const saved:unknown=JSON.parse(savedKey),current:unknown=JSON.parse(currentKey);
  if(!Array.isArray(saved)||!Array.isArray(current))return false;
  return [0,1].some(kind=>{
   const before:unknown=saved[kind],after:unknown=current[kind];
   if(!Array.isArray(before)||!Array.isArray(after))return false;
   const ids=new Set(before.filter(Array.isArray).map(entry=>entry[0]).filter(id=>typeof id==="string"));
   return after.some(entry=>Array.isArray(entry)&&ids.has(entry[0]));
  });
 }catch{return false;}
}

export function unresolvedAccessories(
 addons:Record<string,number>, banners:Record<string,string>,
 eligibleAddonIds:ReadonlySet<string>, compatibleBannerPairs:ReadonlySet<string>,
 staleAddons:readonly string[], staleBanners:readonly string[]
) {
 return {
  addons:[...new Set([...staleAddons,...Object.entries(addons).filter(([id,q])=>q>0&&!eligibleAddonIds.has(id)).map(([id])=>id)])],
  banners:[...new Set([...staleBanners,...Object.entries(banners).filter(([item,id])=>!compatibleBannerPairs.has(JSON.stringify([item,id]))).map(([item])=>item)])],
 };
}

/** Detect removals immediately, even if a later eligibility request is superseded. */
export function removedAccessorySelections(input:{
 selectedItemIds:ReadonlySet<string>; bannerItemIds:readonly string[];
 previouslyPoweredIds:readonly string[]; generatorId:string|null; addonQuantities:Record<string,number>;
}) {
 const {selectedItemIds,bannerItemIds,previouslyPoweredIds,generatorId,addonQuantities}=input;
 const noPoweredItems=previouslyPoweredIds.length>0&&!previouslyPoweredIds.some(id=>selectedItemIds.has(id));
 return {
  banners:bannerItemIds.filter(id=>!selectedItemIds.has(id)),
  addons:noPoweredItems&&generatorId&&(addonQuantities[generatorId]??0)>0?[generatorId]:[]
 };
}

export type CheckoutPowerAnswer=""|"electricity"|"unsure"|"generator_request";

/** A generator request is derived from the same selection that is priced and submitted. */
export function checkoutPowerAnswer(generatorSelected:boolean, savedAnswer:CheckoutPowerAnswer):CheckoutPowerAnswer {
 return generatorSelected?"generator_request":savedAnswer==="generator_request"?"":savedAnswer;
}

/** Once unresolved, a selection stays excluded until explicitly removed or chosen again. */
export function checkoutEstimateAmounts(input:{
 baseCents:number; addonCents:number; bannerCents:number; packagePreview:boolean;
 authoritative:boolean; depositPercent:number; setupCents:number; taxCents?:number;
}) {
 const {baseCents,addonCents,bannerCents,packagePreview,authoritative,depositPercent,setupCents,taxCents=0}=input;
 const totalCents=authoritative?baseCents:baseCents+(packagePreview?0:addonCents)+bannerCents;
 const depositCents=!Number.isSafeInteger(totalCents)?NaN:
  depositPercent===100?totalCents:Math.round(Math.max(0,totalCents-setupCents-taxCents)*depositPercent/100);
 return {totalCents,depositCents};
}
