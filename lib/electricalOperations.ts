import type {ElectricalSnapshot} from "./electricalRequirements";
export function electricalOperations(snapshot:ElectricalSnapshot|null|undefined):string[]{
 if(!snapshot)return [];
 const lines=snapshot.items.filter(i=>i.state!=="nonpowered").map(i=>{
  const devices=i.devices.map(d=>[String(d.count*i.quantity)+" device(s)",d.voltage?d.voltage+" V":"",d.amps?d.amps+" A":"",d.runningWatts?d.runningWatts+" W running":"",d.startingWatts?d.startingWatts+" W starting":""].filter(Boolean).join(" · ")).join("; ");
  return [i.name+" × "+i.quantity,i.state==="unknown"?"Power unknown":devices||"Powered, specifications pending",i.internalInstructions].filter(Boolean).join(" · ");
 });
 if(snapshot.customerAnswer)lines.push("Customer power answer: "+snapshot.customerAnswer);
 if(snapshot.generatorSelected)lines.push("Generator coverage: "+snapshot.assessment+(snapshot.approval?" · Approved":""));
 if(snapshot.officeReview)lines.push("Office electrical review required.");
 return lines;
}
