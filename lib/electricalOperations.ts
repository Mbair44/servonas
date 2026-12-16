import type {ElectricalSnapshot} from "./electricalRequirements";
export function electricalOperations(snapshot:ElectricalSnapshot|null|undefined):string[]{
 if(!snapshot||snapshot.state==="nonpowered"&&!snapshot.generatorSelected&&!snapshot.officeReview)return [];
 const lines=snapshot.items.filter(i=>i.state!=="nonpowered").map(i=>{
  const devices=i.devices.map(d=>[String(d.count*i.quantity)+(d.kind==="blower"?" blower(s)":" device(s)"),d.voltage?d.voltage+" V":"",d.amps?d.amps+" A":"",d.runningWatts?d.runningWatts+" W running":"",d.startingWatts?d.startingWatts+" W starting":""].filter(Boolean).join(" · ")).join("; ");
  return [i.name+" × "+i.quantity,snapshot.legacy?(i.legacyOutlets==null?"Outlet requirement unconfigured":(i.legacyOutlets*i.quantity)+" legacy outlet(s) required"):null,i.state==="unknown"?"Power unknown":devices||(snapshot.legacy&&i.legacyOutlets!=null?"Device load specifications unverified":"Powered, specifications pending"),i.internalInstructions].filter(Boolean).join(" · ");
 });
 if(!snapshot.legacy)lines.push("Required devices: "+snapshot.deviceCount);
 const blowers=snapshot.items.reduce((n,i)=>n+i.quantity*i.devices.filter(d=>d.kind==="blower").reduce((sum,d)=>sum+d.count,0),0);
 const unclassified=snapshot.items.some(i=>i.devices.some(d=>!d.kind));
 if(!snapshot.legacy)lines.push("Required blowers: "+blowers+(unclassified?" (some devices unclassified)":""));
 lines.push("Generator: "+(snapshot.generatorSelected?("Included"+(snapshot.generator?.quantity?" × "+snapshot.generator.quantity:"")):"Not included"));
 const answers:Record<string,string>={electricity:"Customer reports suitable power available",unsure:"Customer unsure about power",generator_request:"Customer requested generator"};
 lines.push(answers[snapshot.customerAnswer??""]??"Customer power availability: not provided");
 lines.push(electricalCoverageLabel(snapshot));
 if(snapshot.officeReview)lines.push("Office electrical review required.");
 return lines;
}

export function electricalPickupOperations(snapshot:ElectricalSnapshot|null|undefined):string[]{
 if(!snapshot||snapshot.state==="nonpowered"&&!snapshot.generatorSelected)return [];
 const lines=snapshot.items.filter(i=>i.state!=="nonpowered").map(i=>i.name+" × "+i.quantity);
 if(snapshot.generatorSelected)lines.push("Collect generator"+(snapshot.generator?.quantity?" × "+snapshot.generator.quantity:""));
 return lines;
}

// Employee equipment counts come from accepted booking lines. Resource ledger
// quantities describe physical requirements and may include multipliers.
export function reconcileOperationalElectrical(snapshot:ElectricalSnapshot|null|undefined,
 lines:Array<{inventory_item_id:string;quantity:number;item_name_snapshot?:string|null}>):ElectricalSnapshot|null {
 if(!snapshot||!Array.isArray(snapshot.items))return null;
 const quantities=new Map<string,number>();
 for(const line of lines){
  if(!line.inventory_item_id||!Number.isSafeInteger(line.quantity)||line.quantity<1)return null;
  quantities.set(line.inventory_item_id,(quantities.get(line.inventory_item_id)??0)+line.quantity);
 }
 const names=new Map(lines.map(line=>[line.inventory_item_id,line.item_name_snapshot]));
 const seen=new Set<string>();
 const items=snapshot.items.flatMap(item=>{
  const quantity=quantities.get(item.id);
  if(!quantity||seen.has(item.id))return [];
  seen.add(item.id);
  return [{...item,quantity}];
 });
 for(const [id,quantity] of quantities)if(!seen.has(id)){
  items.push({id,name:names.get(id)||"Rental item",quantity,state:"unknown",devices:[],customerInstructions:null});
 }
 // Never carry a capacity approval over to different or incomplete equipment.
 const changed=seen.size!==quantities.size||snapshot.items.length!==items.length||
  items.some(item=>snapshot.items.find(old=>old.id===item.id)?.quantity!==item.quantity);
 return {...snapshot,items,state:items.some(i=>i.state==="powered")?"powered":items.some(i=>i.state==="unknown")?"unknown":"nonpowered",deviceCount:items.reduce((n,item)=>n+item.quantity*item.devices.reduce((sum,d)=>sum+d.count,0),0),
  ...(changed?{assessment:"unknown" as const,approval:undefined,officeReview:true}:{})};
}

export function electricalCoverageLabel(snapshot:ElectricalSnapshot|null|undefined):string {
 if(!snapshot)return "Electrical requirements unverified";
 if(snapshot.generatorSelected||snapshot.customerAnswer==="generator_request"){
  return snapshot.assessment==="sufficient"&&snapshot.approval&&!snapshot.officeReview
   ?"Generator coverage approved":"Generator requested · coverage unverified";
 }
 if(snapshot.state==="unknown"||snapshot.items.some(item=>item.state==="unknown"))
  return "Generator not requested · electrical requirements unknown · office review required";
 return "Generator not requested";
}

// Legacy outlet counts describe the booked listing only. They do not prove
// device loads or generator capacity.
export function legacyElectricalSnapshot(
 lines:Array<{inventory_item_id:string;item_name_snapshot?:string|null;quantity:number;inventory_items?:unknown}>,
 answer:string|null,generatorSelected:boolean
):ElectricalSnapshot|null {
 if(!lines.length)return null;
 const items=lines.map(line=>{
  const raw=Array.isArray(line.inventory_items)?line.inventory_items[0]:line.inventory_items;
  const item=raw&&typeof raw==="object"?raw as Record<string,unknown>:{};
  const outlets=typeof item.power_outlets_required==="number"&&Number.isSafeInteger(item.power_outlets_required)&&item.power_outlets_required>=0?item.power_outlets_required:null;
  return {id:line.inventory_item_id,name:line.item_name_snapshot||String(item.name||"Rental item"),
   quantity:line.quantity,state:outlets===null?"unknown" as const:outlets===0?"nonpowered" as const:"powered" as const,
   devices:[],legacyOutlets:outlets,customerInstructions:null,
   internalInstructions:typeof item.power_instructions==="string"?item.power_instructions:null};
 });
 const state=items.some(i=>i.state==="powered")?"powered":items.some(i=>i.state==="unknown")?"unknown":"nonpowered";
 return {items,state,deviceCount:0,legacy:true,assessment:"unknown",generatorSelected,customerAnswer:answer,
  officeReview:generatorSelected||answer==="unsure"||items.some(i=>i.state==="unknown")};
}

// A current, explicit nonpowered profile can resolve an unknown historical
// classification for operations. Accepted snapshots themselves remain unchanged.
export function applyConfirmedNonpoweredProfiles(snapshot:ElectricalSnapshot|null,
 profiles:ReadonlyMap<string,string>):ElectricalSnapshot|null {
 if(!snapshot)return null;
 let changed=false;
 const items=snapshot.items.map(item=>{
  if((item.state!=="unknown"&&!snapshot.legacy)||profiles.get(item.id)!=="nonpowered")return item;
  if(item.state==="nonpowered")return item;
  changed=true;
  return {...item,state:"nonpowered" as const,devices:[],customerInstructions:null,internalInstructions:null};
 });
 if(!changed)return snapshot;
 const state=items.some(i=>i.state==="powered")?"powered":items.some(i=>i.state==="unknown")?"unknown":"nonpowered";
 return {...snapshot,items,state,deviceCount:items.reduce((n,i)=>n+i.quantity*i.devices.reduce((sum,d)=>sum+d.count,0),0),
  assessment:"unknown",approval:undefined,
  officeReview:state==="nonpowered"?snapshot.generatorSelected||snapshot.customerAnswer==="unsure":true};
}
