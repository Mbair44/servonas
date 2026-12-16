/** Keep optional setup selections attached only to equipment still in the cart. */
export function reconcileSetupProductIds(selectedProductIds: readonly string[], currentEquipmentIds: readonly string[], equipmentConfirmed = true) {
  if (!equipmentConfirmed) return [...selectedProductIds];
  const current = new Set(currentEquipmentIds);
  return selectedProductIds.filter(id => current.has(id));
}

export function reconcileRestrictedSetupSelection(input:{selectedProductIds:readonly string[];setupSelected:boolean;currentEquipmentIds:readonly string[];packageSetupRestricted:boolean}){
 const productIds=reconcileSetupProductIds(input.selectedProductIds,input.currentEquipmentIds);
 return {productIds,setupSelected:input.packageSetupRestricted&&input.currentEquipmentIds.length===0?false:input.setupSelected};
}

/** Selection changes and pricing refreshes do not change equipment eligibility. */
export function setupEquipmentEligibilityKey(equipment:readonly {id:string;quantity:number}[],packageSetupRestricted:boolean){
 return JSON.stringify({restricted:packageSetupRestricted,equipment:[...equipment].sort((a,b)=>a.id.localeCompare(b.id))});
}

/** A restricted package-only cart has no eligible setup equipment. Clear its
 * saved setup as soon as cart hydration completes; other package carts wait
 * for authoritative expansion before pruning choices. */
export function setupSelectionReadyToReconcile(input:{selectionHydrated:boolean;cartHydrated:boolean;packagesHydrated:boolean;packageCartActive:boolean;packageQuoteReady:boolean;packageSetupRestricted:boolean}){
 return input.selectionHydrated&&input.cartHydrated&&input.packagesHydrated&&
  (input.packageSetupRestricted||!input.packageCartActive||input.packageQuoteReady);
}
