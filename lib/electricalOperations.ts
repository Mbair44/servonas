import type {ElectricalSnapshot} from "./electricalRequirements";
export function electricalOperations(snapshot:ElectricalSnapshot|null|undefined):string[]{
 if(!snapshot)return [];
 const lines=snapshot.items.filter(i=>i.state!=="nonpowered").map(i=>{
  const devices=i.devices.map(d=>[String(d.count*i.quantity)+(d.kind==="blower"?" blower(s)":" device(s)"),d.voltage?d.voltage+" V":"",d.amps?d.amps+" A":"",d.runningWatts?d.runningWatts+" W running":"",d.startingWatts?d.startingWatts+" W starting":""].filter(Boolean).join(" · ")).join("; ");
  return [i.name+" × "+i.quantity,i.state==="unknown"?"Power unknown":devices||"Powered, specifications pending",i.internalInstructions].filter(Boolean).join(" · ");
 });
 lines.push("Required devices: "+snapshot.deviceCount);
 const blowers=snapshot.items.reduce((n,i)=>n+i.quantity*i.devices.filter(d=>d.kind==="blower").reduce((sum,d)=>sum+d.count,0),0);
 const unclassified=snapshot.items.some(i=>i.devices.some(d=>!d.kind));
 lines.push("Required blowers: "+blowers+(unclassified?" (some devices unclassified)":""));
 lines.push("Generator: "+(snapshot.generatorSelected?("Included"+(snapshot.generator?.quantity?" × "+snapshot.generator.quantity:"")):"Not included"));
 const answers:Record<string,string>={electricity:"Customer reports suitable power available",unsure:"Customer unsure about power",generator_request:"Customer requested generator"};
 lines.push(answers[snapshot.customerAnswer??""]??"Customer power availability: not provided");
 if(snapshot.generatorSelected)lines.push("Generator coverage: "+snapshot.assessment+(snapshot.approval?" · Approved":""));
 if(snapshot.officeReview)lines.push("Office electrical review required.");
 return lines;
}

export function electricalPickupOperations(snapshot:ElectricalSnapshot|null|undefined):string[]{
 if(!snapshot)return [];
 const lines=snapshot.items.filter(i=>i.state!=="nonpowered").map(i=>i.name+" × "+i.quantity);
 if(snapshot.generatorSelected)lines.push("Collect generator"+(snapshot.generator?.quantity?" × "+snapshot.generator.quantity:""));
 return lines;
}
