import type {Workspace} from "@servonas/shared";
import type {Experience} from "./preferences";

export type TabId = "home" | "bookings" | "messages" | "team" | "more" | "my-day" | "jobs" | "timecards";
export type Destination = {id: TabId; label: string; symbol: string; available: boolean};
export function canMessage(workspace: Workspace) {
  return ["owner", "admin", "manager"].includes(workspace.membershipRole);
}
export function canUseExperience(workspace: Workspace, experience: Experience) {
  return experience === "office"
    ? workspace.availableCapabilities.includes("operational_dashboard")
    : workspace.technicianEligible;
}
export function destinations(workspace: Workspace, experience: Experience): Destination[] {
  if (!canUseExperience(workspace, experience)) return [];
  const messages: Destination = {id:"messages",label:"Messages",symbol:"▤",available:canMessage(workspace)};
  const more: Destination = {id:"more",label:"More",symbol:"•••",available:true};
  return experience === "office" ? [
    {id:"home",label:"Home",symbol:"⌂",available:true},
    {id:"bookings",label:"Bookings",symbol:"▦",available:true},
    messages, {id:"team",label:"Team",symbol:"♙",available:false}, more,
  ] : [
    {id:"my-day",label:"My Day",symbol:"⌂",available:true},
    {id:"jobs",label:"Jobs",symbol:"▣",available:true},
    {...messages,available:false}, {id:"timecards",label:"Timecards",symbol:"◷",available:true}, more,
  ];
}
// Future surfaces stay unavailable until their authorized read APIs exist.
export function destinationRoute(id: TabId, businessId: string): {pathname:string;params:Record<string,string>} | null {
  switch(id) {
    case "home": return {pathname:"/office/[businessId]",params:{businessId}};
    case "bookings": return {pathname:"/bookings/[businessId]",params:{businessId}};
    case "my-day": return {pathname:"/technician/[businessId]",params:{businessId}};
    case "jobs": return {pathname:"/technician/[businessId]",params:{businessId,view:"jobs"}};
    case "messages": return {pathname:"/messages/[businessId]",params:{businessId}};
    case "timecards": return {pathname:"/timecards/[businessId]",params:{businessId}};
    case "more": return {pathname:"/",params:{section:"more"}};
    default: return null;
  }
}
export function activeDestination(path: string, section?: string, view?: string): TabId | null {
  if (path === "/" && section === "more") return "more";
  if (/^\/office\/[^/]+$/.test(path)) return "home";
  if (/^\/bookings\/[^/]+$/.test(path)) return "bookings";
  if (/^\/technician\/[^/]+$/.test(path)) return view === "jobs" ? "jobs" : "my-day";
  if (/^\/messages\/[^/]+$/.test(path)) return "messages";
  if (/^\/timecards\/[^/]+$/.test(path)) return "timecards";
  return null;
}

/** Resolve only against the current server-authorized workspace list. */
export function resolveTabAccess(workspaces:Workspace[],path:string,active:TabId,savedWorkspace:string|null,savedExperience:string|null){
 const pathId=path==="/"?null:path.split("/")[2];
 const workspace=pathId?workspaces.find(w=>w.id===pathId):workspaces.find(w=>w.id===savedWorkspace)??workspaces[0];
 if(!workspace)return null;
 const experience:Experience|null=path.startsWith("/office/")||path.startsWith("/bookings/")?"office":
  path.startsWith("/technician/")||path.startsWith("/timecards/")?"technician":
  savedExperience==="office"||savedExperience==="technician"?savedExperience:
  canUseExperience(workspace,"office")?"office":canUseExperience(workspace,"technician")?"technician":null;
 if(!experience||!canUseExperience(workspace,experience)||!destinations(workspace,experience).some(d=>d.id===active&&d.available))return null;
 return {workspace,experience};
}

/** Public Expo Router paths that carry a workspace identity. */
export function routeWorkspace(path:string):{id:string;experience:Experience|null}|null{
 const parts=path.split("/").filter(Boolean);
 if(!parts[1])return null;
 if(parts[0]==="office")return {id:parts[1],experience:"office"};
 if(parts[0]==="technician"||parts[0]==="timecards")return {id:parts[1],experience:"technician"};
 if(["bookings","booking-settings","rental-notice"].includes(parts[0]))return {id:parts[1],experience:"office"};
 if(parts[0]==="messages"||parts[0]==="jobs"||parts[0]==="job-message")return {id:parts[1],experience:null};
 return null;
}
