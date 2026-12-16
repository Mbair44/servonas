/** Eligibility responses belong to the exact cart and rental period requested. */
export function accessoryEligibilityReady(resolvedKey:string|null, currentKey:string|null):boolean {
 return currentKey!==null && resolvedKey===currentKey;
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
 authoritative:boolean; depositPercent:number; setupCents:number;
}) {
 const {baseCents,addonCents,bannerCents,packagePreview,authoritative,depositPercent,setupCents}=input;
 const totalCents=authoritative?baseCents:baseCents+(packagePreview?0:addonCents)+bannerCents;
 const depositCents=!Number.isSafeInteger(totalCents)?NaN:
  depositPercent===100?totalCents:Math.round(Math.max(0,totalCents-setupCents)*depositPercent/100);
 return {totalCents,depositCents};
}
