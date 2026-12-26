import type {MobileFinancialDashboard,Workspace} from "@servonas/shared";
import type {Layout,Widget} from "./dashboard-layout";

export function financialDashboardEnabled(workspace:Workspace,layout:Layout,eligible:Widget[]){
 return ["owner","admin","manager"].includes(workspace.membershipRole)&&workspace.availableCapabilities.includes("financial_dashboard")&&
  eligible.includes("financial")&&layout.some(w=>w.id==="financial"&&w.visible);
}
export function visibleFinancialDashboard(enabled:boolean,foregroundVerified:boolean,query:{
 isFetching:boolean;isError:boolean;data?:MobileFinancialDashboard;
}):MobileFinancialDashboard|null{
 return enabled&&foregroundVerified&&!query.isFetching&&!query.isError?query.data??null:null;
}
