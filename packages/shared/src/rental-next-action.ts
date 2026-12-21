type Operation={type:"delivery"|"pickup";status:string;employees:string[];startsAt:string|null};
// Presentation of the next operation. Mutations remain governed by the existing
// operation-specific authorization and transition contracts.
export function nextRentalAction(status:string,operations:Operation[]){
 if(!["confirmed","paid"].includes(status))return null;
 const next=[...operations].filter(o=>!["completed","canceled"].includes(o.status))
  .sort((a,b)=>String(a.startsAt??"9999").localeCompare(String(b.startsAt??"9999"))||a.type.localeCompare(b.type))[0];
 if(!next)return null;
 return {type:next.type,label:next.employees.length?`View ${next.type}`:`Review ${next.type} assignment`};
}
