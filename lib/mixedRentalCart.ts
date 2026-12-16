export type RentalSelection={kind:"rental"|"package"|"addon";id:string;quantity:number};
export type CartPreviewLine=RentalSelection&{name:string;unitPriceCents:number;subtotalCents:number;savingsCents?:number};
export type MixedRentalCartPreview={electrical?:ReturnType<typeof import("./electricalRequirements").electricalSnapshot>;lines:CartPreviewLine[];rentalSubtotalCents:number;addonSubtotalCents:number;discountCents:number;totalCents:number;available:boolean;issues:string[];promoError?:string;eligibleAddons:import("./customerCatalogAddonUi").CustomerCatalogAddon[];equipment:{inventoryItemId:string;quantity:number}[]};

const uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export function parseRentalSelections(value:unknown):RentalSelection[]{
 if(!Array.isArray(value)||!value.length||value.length>50)throw Error("Choose between 1 and 50 cart lines.");
 const keys=new Set<string>();
 return value.map(entry=>{
  if(!entry||typeof entry!=="object"||Array.isArray(entry)||Object.keys(entry).some(key=>!["kind","id","quantity"].includes(key))||
   !["rental","package","addon"].includes(entry.kind)||typeof entry.id!=="string"||!uuid.test(entry.id)||
   !Number.isInteger(entry.quantity)||entry.quantity<1||entry.quantity>10000)throw Error("Choose valid rental quantities.");
  const id=entry.id.toLowerCase(),key=`${entry.kind}:${id}`;
  if(keys.has(key))throw Error("Each rental selection must appear only once.");
  keys.add(key);
  return {kind:entry.kind,id,quantity:entry.quantity};
 });
}

export function cartSelections(rentals:Record<string,number>,packages:Record<string,number>,addons:Record<string,number>):RentalSelection[]{
 return ([["rental",rentals],["package",packages],["addon",addons]] as const).flatMap(([kind,entries])=>
  Object.entries(entries).filter(([,quantity])=>quantity>0).map(([id,quantity])=>({kind,id,quantity})));
}

export function mixedCartEquipment(selections:RentalSelection[],packages:Map<string,{inventoryItemId:string;quantity:number}[]>){
 const quantities=new Map<string,number>();
 for(const line of selections){
  if(line.kind==="addon")continue;
  const items=line.kind==="rental"?[{inventoryItemId:line.id,quantity:1}]:packages.get(line.id);
  if(!items)throw Error("A package in your cart is no longer available. Remove it to continue.");
  for(const item of items)quantities.set(item.inventoryItemId,(quantities.get(item.inventoryItemId)??0)+line.quantity*item.quantity);
 }
 if(quantities.size>50||[...quantities.values()].some(quantity=>!Number.isSafeInteger(quantity)||quantity>10000))
  throw Error("The cart exceeds the supported equipment quantities.");
 return [...quantities].map(([inventoryItemId,quantity])=>({inventoryItemId,quantity}));
}

export function mixedResourceShortfalls(resources:{name:string;required:number;available:number}[]){
 return resources.filter(item=>item.required>item.available).map(item=>`${item.name}: cart needs ${item.required}, ${item.available} available.`);
}

export function mixedCartSubtotals(lines:CartPreviewLine[]){
 let rentalSubtotalCents=0,addonSubtotalCents=0;
 for(const line of lines){
  if(![line.unitPriceCents,line.subtotalCents].every(value=>Number.isSafeInteger(value)&&value>=0)||line.subtotalCents!==line.unitPriceCents*line.quantity)
   throw Error("Cart prices could not be verified.");
  if(line.kind==="addon")addonSubtotalCents+=line.subtotalCents;
  else rentalSubtotalCents+=line.subtotalCents;
 }
 if(!Number.isSafeInteger(rentalSubtotalCents+addonSubtotalCents))throw Error("Cart prices could not be verified.");
 return {rentalSubtotalCents,addonSubtotalCents};
}
