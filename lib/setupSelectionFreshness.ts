/** Keep optional setup selections attached only to equipment still in the cart. */
export function reconcileSetupProductIds(selectedProductIds: readonly string[], currentEquipmentIds: readonly string[], equipmentConfirmed = true) {
  if (!equipmentConfirmed) return [...selectedProductIds];
  const current = new Set(currentEquipmentIds);
  return selectedProductIds.filter(id => current.has(id));
}

/** Wait for restored carts and authoritative package expansion before pruning saved choices. */
export function setupSelectionReadyToReconcile(input:{selectionHydrated:boolean;cartHydrated:boolean;packagesHydrated:boolean;packageCartActive:boolean;packageQuoteReady:boolean;packageSetupRestricted:boolean}){
 return input.selectionHydrated&&input.cartHydrated&&input.packagesHydrated&&
  (!input.packageCartActive||input.packageQuoteReady)&&!input.packageSetupRestricted;
}
