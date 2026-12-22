import React from "react";
import {createRoot} from "react-dom/client";
import {OwnerDashboard,TechnicianDashboard,DashboardClockPanel,DashboardClockReadout} from "../../apps/mobile/components/dashboard-ui";
import {MobileTabBar} from "../../apps/mobile/components/mobile-tab-bar";
import {Screen} from "../../apps/mobile/components/mobile-ui";
import {dashboardDestination} from "../../apps/mobile/lib/dashboardLaunch";
import {destinations} from "../../apps/mobile/lib/destinations";
import {useAppTheme} from "../jira173-phase6b-preview/theme";
import type {Workspace} from "@servonas/shared";
const params=new URLSearchParams(location.search),field=params.get("role")==="technician";
const workspace:Workspace=field?
 {id:"field",displayName:"Copper State Bounce",membershipRole:"staff",technicianEligible:true,availableCapabilities:["assigned_jobs_read"]}:
 {id:"office",displayName:"Copper State Bounce",membershipRole:"owner",technicianEligible:false,availableCapabilities:["operational_dashboard"]};
const experience=field?"technician":"office";
const route=dashboardDestination({path:"/",account:"fixture",checkedAccount:"fixture",phase:"ready",workspace,experience});
const noop=()=>{};
function App(){
 const {colors}=useAppTheme();
 return <div style={{height:"100vh",display:"flex",flexDirection:"column",background:colors.background}}>
  <div style={{height:44,flexShrink:0,display:"flex",justifyContent:"space-between",padding:"12px 25px 0",fontSize:14,fontWeight:700,color:colors.navy}}><span>9:41</span><span>●●●  ▰</span></div>
  <div style={{flex:1,minHeight:0,display:"flex",flexDirection:"column",overflow:"hidden"}}><Screen>{route&&(field?
   <TechnicianDashboard data={{workspace,technician:{displayName:"Alex Rivera"},currentJob:null,todayJobs:[],upcomingJobs:[]} as any}
    onWorkspace={noop} onJob={noop} clock={<DashboardClockPanel status="Clocked Out"><DashboardClockReadout today="0h 00m" week="0h 00m"><span style={{color:colors.muted}}>Ready to clock in</span></DashboardClockReadout></DashboardClockPanel>}/>:
   <OwnerDashboard data={{workspace,operational:{timezone:"America/Phoenix",asOfDate:"2026-12-21",jobsToday:8,inProgressJobs:3,unassignedJobs:2,pendingBookings:1,techniciansWorking:4}} as any}
    upcoming={[]} upcomingLoading={false} upcomingError={false} truncated={false}
    layout={[{id:"operations",visible:true},{id:"attention",visible:true},{id:"upcoming",visible:true}]}
    onWorkspace={noop} onCreate={noop} onEdit={noop} onJob={noop} onSchedule={noop} onRetry={noop} canCreate displayName="Matthew"/>)}</Screen></div>
  <MobileTabBar tabs={destinations(workspace,experience)} active={field?"my-day":"home"} onSelect={noop} unreadCount={field?0:2}/>
  <div style={{height:22,background:colors.card,display:"grid",placeItems:"center"}}><div style={{width:115,height:4,borderRadius:5,background:colors.navy}}/></div>
 </div>;
}
createRoot(document.getElementById("root")!).render(<App/>);
