import type {Workspace, AssignedJobSummary} from "@servonas/shared";

export const widgets = ["operations","attention","upcoming","workforce","financial"] as const;
export type Widget = typeof widgets[number];
export type Layout = {id:Widget;visible:boolean}[];
export const widgetLabels:Record<Widget,string> = {
 operations:"Today’s operations",attention:"Needs attention",upcoming:"Upcoming bookings",
 workforce:"Workforce",financial:"Financial overview",
};
export function eligibleWidgets(workspace:Workspace):Widget[]{
 if(!workspace.availableCapabilities.includes("operational_dashboard"))return [];
 return widgets.filter(id=>id!=="financial"||(["owner","admin","manager"].includes(workspace.membershipRole)&&workspace.availableCapabilities.includes("financial_dashboard")));
}
export function defaultLayout(eligible:Widget[]):Layout{
 return eligible.map(id=>({id,visible:id==="operations"||id==="attention"||id==="upcoming"}));
}
export function readLayout(raw:string|null,eligible:Widget[]):Layout{
 if(!raw)return defaultLayout(eligible);
 try{
  const parsed:unknown=JSON.parse(raw);
  if(!Array.isArray(parsed))return defaultLayout(eligible);
  const seen=new Set<Widget>(), result:Layout=[];
  for(const entry of parsed){
   if(!entry||typeof entry!=="object"||!eligible.includes(entry.id)||seen.has(entry.id)||typeof entry.visible!=="boolean")continue;
   seen.add(entry.id);result.push({id:entry.id,visible:entry.visible});
  }
  return [...result,...defaultLayout(eligible).filter(e=>!seen.has(e.id))];
 }catch{return defaultLayout(eligible);}
}
export function moveWidget(layout:Layout,id:Widget,delta:-1|1):Layout{
 const index=layout.findIndex(e=>e.id===id),target=index+delta;
 if(index<0||target<0||target>=layout.length)return layout;
 const result=[...layout];[result[index],result[target]]=[result[target],result[index]];return result;
}
export function dashboardKey(userId:string,businessId:string){return `servonas.dashboard.v1.${userId}.${businessId}`;}
export function nextAssignedJob(current:AssignedJobSummary|null,today:AssignedJobSummary[],upcoming:AssignedJobSummary[]):AssignedJobSummary|null{
 if(current)return current;
 const terminal=new Set(["completed","canceled","declined"]);
 return [...today,...upcoming].filter(j=>!terminal.has(j.status)).sort((a,b)=>
  (a.startsAt?Date.parse(a.startsAt):Infinity)-(b.startsAt?Date.parse(b.startsAt):Infinity)||a.jobNumber-b.jobNumber)[0]??null;
}
