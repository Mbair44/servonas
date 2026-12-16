import {isPublicElectricalSnapshot} from "./electricalRequirements";
import type {CustomerCatalogAddon} from "./customerCatalogAddonUi";

export type RentalSelection={kind:"rental"|"package"|"addon";id:string;quantity:number};
export type CartPreviewLine=RentalSelection&{name:string;unitPriceCents:number;subtotalCents:number;savingsCents?:number};
export type MixedRentalCartPreview={electrical?:import("./electricalRequirements").PublicElectricalSnapshot;lines:CartPreviewLine[];rentalSubtotalCents:number;addonSubtotalCents:number;discountCents:number;totalCents:number;available:boolean;issues:string[];promoError?:string;eligibleAddons:import("./customerCatalogAddonUi").CustomerCatalogAddon[];equipment:{inventoryItemId:string;quantity:number}[]};

const isRecord=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const isNonnegativeNumber=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value)&&value>=0;
const isAddon=(value:unknown):value is CustomerCatalogAddon=>isRecord(value)&&
 typeof value.id==="string"&&typeof value.name==="string"&&
 (value.description===null||typeof value.description==="string")&&
 (value.imageUrl===null||typeof value.imageUrl==="string")&&isNonnegativeNumber(value.unitPriceCents)&&
 Number.isInteger(value.maxQuantity)&&Number(value.maxQuantity)>0&&
 (value.isPowerGenerator===undefined||typeof value.isPowerGenerator==="boolean");

export function isMixedRentalCartPreview(value:unknown):value is MixedRentalCartPreview{
 if(!isRecord(value)||!Array.isArray(value.lines)||!Array.isArray(value.issues)||
  !value.issues.every(issue=>typeof issue==="string")||!Array.isArray(value.eligibleAddons)||
  !value.eligibleAddons.every(isAddon)||!Array.isArray(value.equipment)||
  !value.equipment.every(item=>isRecord(item)&&typeof item.inventoryItemId==="string"&&
    Number.isInteger(item.quantity)&&Number(item.quantity)>0)||
  !["rentalSubtotalCents","addonSubtotalCents","discountCents","totalCents"].every(key=>isNonnegativeNumber(value[key]))||
  typeof value.available!=="boolean"||(value.promoError!==undefined&&typeof value.promoError!=="string")||
  (value.electrical!==undefined&&!isPublicElectricalSnapshot(value.electrical)))return false;
 return value.lines.every(line=>isRecord(line)&&
  (line.kind==="rental"||line.kind==="package"||line.kind==="addon")&&
  typeof line.id==="string"&&Number.isInteger(line.quantity)&&Number(line.quantity)>0&&
  typeof line.name==="string"&&isNonnegativeNumber(line.unitPriceCents)&&
  isNonnegativeNumber(line.subtotalCents)&&
  (line.savingsCents===undefined||isNonnegativeNumber(line.savingsCents)));
}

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

/** Package contents remain in inventory and rental pricing, but a tenant's
 * package setup restriction leaves only separately selected rentals eligible. */
export function mixedCartSetupEquipment(selections:RentalSelection[],equipment:{inventoryItemId:string;quantity:number}[],restrictPackageSetup:boolean){
 if(!restrictPackageSetup)return equipment;
 return selections.filter(line=>line.kind==="rental").map(line=>({inventoryItemId:line.id,quantity:line.quantity}));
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
