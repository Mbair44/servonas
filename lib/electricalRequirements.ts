export type ElectricalState="unknown"|"nonpowered"|"powered";
export type DeviceSpec={kind?:"blower"|"other";count:number;horsepower?:number|null;voltage?:number|null;amps?:number|null;runningWatts?:number|null;startingWatts?:number|null;startingAmps?:number|null};
export type CircuitSpec={voltage:number;amps:number;outlets:number;surgeAmps?:number|null};
export type PowerProfile={state:ElectricalState;devices:DeviceSpec[];customer_instructions?:string|null;internal_instructions?:string|null};
export type GeneratorProfile={running_watts:number|null;surge_watts:number|null;voltage:number|null;circuits:CircuitSpec[]};
export type ElectricalItem={id:string;name?:string;power_outlets_required?:number|null;power_instructions?:string|null;profile?:PowerProfile|null};
export type EquipmentQuantity={inventoryItemId:string;quantity:number};
export type ElectricalSnapshot={items:Array<{id:string;name:string;quantity:number;state:ElectricalState;devices:DeviceSpec[];customerInstructions:string|null;internalInstructions?:string|null;legacyOutlets?:number|null}>;legacy?:true;state:ElectricalState;deviceCount:number;assessment:"sufficient"|"insufficient"|"unknown";generatorSelected:boolean;customerAnswer:string|null;officeReview:boolean;approval?:unknown;generator?:{catalogId:string;quantity:number;specifications:GeneratorProfile|null}};
export type PublicElectricalSnapshot=Omit<ElectricalSnapshot,"items">&{
 items:Array<Omit<ElectricalSnapshot["items"][number],"internalInstructions">>;
};

const isRecord=(value:unknown):value is Record<string,unknown>=>
 value!==null&&typeof value==="object"&&!Array.isArray(value);
const isNullableNumber=(value:unknown):value is number|null=>value===null||typeof value==="number"&&Number.isFinite(value);
const isElectricalState=(value:unknown):value is ElectricalState=>value==="unknown"||value==="nonpowered"||value==="powered";

export function isPublicElectricalSnapshot(value:unknown):value is PublicElectricalSnapshot{
 if(!isRecord(value)||!Array.isArray(value.items)||!isElectricalState(value.state)||
  typeof value.deviceCount!=="number"||!Number.isInteger(value.deviceCount)||value.deviceCount<0||
  !["sufficient","insufficient","unknown"].includes(String(value.assessment))||
  typeof value.generatorSelected!=="boolean"||value.customerAnswer!==null&&typeof value.customerAnswer!=="string"||
  typeof value.officeReview!=="boolean")return false;
 const validItems=value.items.every(item=>{
  if(!isRecord(item)||typeof item.id!=="string"||!item.id||typeof item.name!=="string"||
   !Number.isInteger(item.quantity)||Number(item.quantity)<1||!isElectricalState(item.state)||
   !(item.customerInstructions===null||typeof item.customerInstructions==="string")||
   "internalInstructions" in item||!Array.isArray(item.devices))return false;
  return item.devices.every(device=>isRecord(device)&&
   (device.kind===undefined||device.kind==="blower"||device.kind==="other")&&
   Number.isInteger(device.count)&&Number(device.count)>0&&
   (device.horsepower===undefined||isNullableNumber(device.horsepower)&& (device.horsepower===null||Number(device.horsepower)>0))&&
   (device.voltage===undefined||isNullableNumber(device.voltage))&&
   (device.amps===undefined||isNullableNumber(device.amps))&&
   (device.runningWatts===undefined||isNullableNumber(device.runningWatts))&&
   (device.startingWatts===undefined||isNullableNumber(device.startingWatts))&&
   (device.startingAmps===undefined||isNullableNumber(device.startingAmps)));
 });
 if(!validItems)return false;
 if(value.generator===undefined)return true;
 if(!isRecord(value.generator)||typeof value.generator.catalogId!=="string"||
  !Number.isInteger(value.generator.quantity)||Number(value.generator.quantity)<1)return false;
 const profile=value.generator.specifications;
 if(profile===null)return true;
 if(!isRecord(profile)||!isNullableNumber(profile.running_watts)||!isNullableNumber(profile.surge_watts)||
  !isNullableNumber(profile.voltage)||!Array.isArray(profile.circuits))return false;
 return profile.circuits.every(circuit=>isRecord(circuit)&&
  typeof circuit.voltage==="number"&&Number.isFinite(circuit.voltage)&&
  typeof circuit.amps==="number"&&Number.isFinite(circuit.amps)&&
  Number.isInteger(circuit.outlets)&&Number(circuit.outlets)>0&&
  (circuit.surgeAmps===undefined||isNullableNumber(circuit.surgeAmps)));
}

export function optionalPositiveNumber(raw:unknown):number|null {
 if(raw===null||raw===undefined||String(raw).trim()==="")return null;
 const n=Number(raw);
 if(!Number.isFinite(n)||n<=0)throw Error("Enter a positive number or leave blank.");
 return n;
}
export function electricalSnapshot(items:ElectricalItem[],equipment:EquipmentQuantity[],generatorSelected=false,customerAnswer:string|null=null):ElectricalSnapshot {
 const byId=new Map(items.map(i=>[i.id,i]));
 const resolved=equipment.filter(e=>e.quantity>0).map(e=>{
  const item=byId.get(e.inventoryItemId),legacy=item?.power_outlets_required;
  const profile=item?.profile;
  const state=profile?.state??(legacy==null?"unknown":legacy===0?"nonpowered":"powered");
  // Legacy outlets do not establish device count or electrical load.
  return {id:e.inventoryItemId,name:item?.name??"Rental",quantity:e.quantity,state,
   devices:state==="powered"?(profile?.devices??[]).map(d=>({...d})):[],
   customerInstructions:state==="powered"?(profile?.customer_instructions??item?.power_instructions??null):null,
   internalInstructions:profile?.internal_instructions??null};
 });
 const state=resolved.some(i=>i.state==="powered")?"powered":resolved.some(i=>i.state==="unknown")?"unknown":"nonpowered";
 return {items:resolved,state,deviceCount:resolved.reduce((n,i)=>n+i.quantity*i.devices.reduce((s,d)=>s+d.count,0),0),
  assessment:"unknown",generatorSelected,customerAnswer:state==="nonpowered"?null:customerAnswer,
  officeReview:customerAnswer==="unsure"||resolved.some(i=>i.state==="unknown"||i.state==="powered"&&(!i.devices.length||i.devices.some(d=>!d.voltage||!d.amps||!d.runningWatts||!d.startingWatts)))||generatorSelected};
}
/** Prove a feasible allocation with simultaneous startup. If a conservative
 * allocation cannot be proven, retain the review state. */
export function assessGenerator(snapshot:ElectricalSnapshot,generator:GeneratorProfile|null,quantity:number):ElectricalSnapshot["assessment"] {
 if(snapshot.state!=="powered"||snapshot.items.some(i=>i.state==="unknown")||!generator||!Number.isSafeInteger(quantity)||quantity<1)return "unknown";
 const devices=snapshot.items.filter(i=>i.state==="powered").flatMap(i=>i.devices.map(d=>({...d,count:d.count*i.quantity})));
 if(!devices.length||snapshot.items.some(i=>i.state==="powered"&&!i.devices.length)||
  devices.some(d=>!d.voltage||!d.amps||!d.runningWatts||!d.startingWatts||!d.startingAmps||!Number.isSafeInteger(d.count)||d.count<1)||
  !generator.running_watts||!generator.surge_watts||!generator.voltage||!generator.circuits.length||
  generator.circuits.some(c=>!c.voltage||!c.amps||!c.surgeAmps||!Number.isSafeInteger(c.outlets)||c.outlets<1))return "unknown";
 if(devices.some(d=>d.voltage!==generator.voltage))return "insufficient";
 const count=devices.reduce((n,d)=>n+d.count,0),run=devices.reduce((n,d)=>n+d.count*d.runningWatts!,0),
  start=devices.reduce((n,d)=>n+d.count*d.startingWatts!,0);
 const circuits=generator.circuits.filter(c=>c.voltage===generator.voltage);
 if(!circuits.length||run>generator.running_watts*quantity||start>generator.surge_watts*quantity||
  count>circuits.reduce((n,c)=>n+c.outlets,0)*quantity)return "insufficient";
 if(count>1000||quantity>100)return "unknown";
 const units=Array.from({length:quantity},()=>({run:generator.running_watts!,start:generator.surge_watts!,
  circuits:circuits.map(c=>({amps:c.amps,surge:c.surgeAmps!,outlets:c.outlets}))}));
 for(const d of [...devices].sort((a,b)=>b.startingWatts!-a.startingWatts!)){
  for(let n=0;n<d.count;n++){
   let placed=false;
   for(const unit of units){
    if(unit.run<d.runningWatts!||unit.start<d.startingWatts!)continue;
    const circuit=unit.circuits.find(c=>c.outlets>=1&&c.amps>=d.amps!&&c.surge>=d.startingAmps!);
    if(!circuit)continue;
    unit.run-=d.runningWatts!;unit.start-=d.startingWatts!;
    circuit.amps-=d.amps!;circuit.surge-=d.startingAmps!;circuit.outlets--;placed=true;break;
   }
   if(!placed)return "unknown";
  }
 }
 return "sufficient";
}
export function snapshotReminder(s:ElectricalSnapshot|null|undefined):string {
 if(!s||s.state==="nonpowered")return "";
 if(s.generatorSelected&&s.assessment==="sufficient"&&s.approval&&!s.officeReview&&s.customerAnswer!=="unsure")return "";
 const instructions=[...new Set(s.items.filter(i=>i.state==="powered").map(i=>i.customerInstructions).filter((v):v is string=>Boolean(v?.trim())))];
 if(s.officeReview||s.customerAnswer==="unsure"||s.state==="unknown"||s.items.some(i=>i.state==="unknown"))return s.generatorSelected||s.customerAnswer==="generator_request"?"Our office will confirm electrical requirements and generator coverage before your event.":"Our office will confirm electrical requirements before your event.";
 return instructions.length?instructions.join(" "):"Please confirm suitable electrical power with our office before your event.";
}
