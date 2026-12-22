type Item={inventory_item_id?:string;quantity:number;item_name_snapshot?:string|null;inventory_items?:unknown};
type Profile={inventory_item_id:string;state:string;devices:unknown};

// These are current operational specifications. Outlet counts do not establish
// blower quantities or horsepower, so leave unverified values unknown.
export function bookingBlowerInstructions(items:Item[],profiles:Profile[],businessId:string){
 const byId=new Map(profiles.map(p=>[p.inventory_item_id,p]));
 return items.flatMap<{name:string;quantity:number|null;horsepower:number|null}>(item=>{
  if(!Number.isSafeInteger(item.quantity)||item.quantity<1)return [];
  const raw=Array.isArray(item.inventory_items)?item.inventory_items[0]:item.inventory_items;
  const record=raw&&typeof raw==="object"?raw as {name?:string;business_id?:string;power_outlets_required?:number|null}:{};
  const inventory=record.business_id===businessId?record:{} as {name?:string;power_outlets_required?:number|null};
  const name=item.item_name_snapshot||inventory.name||"Rental item",profile=byId.get(item.inventory_item_id??"");
  if(profile?.state==="nonpowered")return [];
  const devices=Array.isArray(profile?.devices)?profile.devices:[];
  const blowers=devices.flatMap((d:unknown)=>{
   if(!d||typeof d!=="object")return [];
   const v=d as {kind?:unknown;count?:unknown;horsepower?:unknown};
   if(v.kind!=="blower"||typeof v.count!=="number"||!Number.isSafeInteger(v.count)||v.count<1||!Number.isSafeInteger(v.count*item.quantity))return [];
   return [{name,quantity:v.count*item.quantity,horsepower:typeof v.horsepower==="number"&&Number.isFinite(v.horsepower)&&v.horsepower>0?v.horsepower:null}];
  });
  if(blowers.length)return blowers;
  if(profile?.state==="powered"||(!profile&&typeof inventory.power_outlets_required==="number"&&inventory.power_outlets_required>0))return [{name,quantity:null,horsepower:null}];
  return [];
 });
}
