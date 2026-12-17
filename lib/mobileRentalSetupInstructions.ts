import {readAcceptedRentalSetup} from "@/lib/rentalSetupService";

export function mobileRentalSetupInstructions(taxSnapshot:unknown,items:readonly {inventory_item_id:string;item_name_snapshot:string|null;inventory_items?:{name:string}|{name:string}[]|null}[]){
 const accepted=readAcceptedRentalSetup(taxSnapshot);
 if(!accepted)return null;
 const names=new Map(items.map(item=>[item.inventory_item_id,item.item_name_snapshot||(Array.isArray(item.inventory_items)?item.inventory_items[0]?.name:item.inventory_items?.name)||"Rental item"]));
 return {required:accepted.selected,name:accepted.name||"Setup and teardown",description:accepted.description,
  equipment:accepted.selected?accepted.equipment.map(item=>({inventoryItemId:item.key,name:names.get(item.key)??"Rental item",quantity:item.quantity})):[]};
}
