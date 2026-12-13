/** Keep optional setup selections attached only to equipment still in the cart. */
export function reconcileSetupProductIds(selectedProductIds: readonly string[], currentEquipmentIds: readonly string[], equipmentConfirmed = true) {
  if (!equipmentConfirmed) return [...selectedProductIds];
  const current = new Set(currentEquipmentIds);
  return selectedProductIds.filter(id => current.has(id));
}
