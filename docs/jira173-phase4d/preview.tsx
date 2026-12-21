import React from "react";
import {createRoot} from "react-dom/client";
import {ThemeProvider,useAppTheme} from "../../apps/mobile/components/theme-provider";
import {OwnerDashboard,TechnicianDashboard,DashboardEditor,DashboardClockPanel,DashboardClockReadout,DashboardButton} from "../../apps/mobile/components/dashboard-ui";
import {Screen} from "../../apps/mobile/components/mobile-ui";
import {MobileTabBar} from "../../apps/mobile/components/mobile-tab-bar";
import {destinations} from "../../apps/mobile/lib/destinations";
import {defaultLayout,eligibleWidgets} from "../../apps/mobile/lib/dashboard-layout";
const query=new URLSearchParams(location.search),empty=query.has("empty"),tech=query.has("tech"),edit=query.has("edit"),shift=query.get("shift")??"Clocked In";
const workspace={id:"11111111-1111-4111-8111-111111111111",displayName:"Desert Events",membershipRole:query.has("manager")?"manager":"owner",technicianEligible:true,availableCapabilities:query.has("manager")?["operational_dashboard"]:["operational_dashboard","financial_dashboard","assigned_jobs_read"]};
const jobs=[{id:"22222222-2222-4222-8222-222222222222",businessId:workspace.id,jobNumber:1042,title:"Festival equipment delivery",status:"scheduled",priority:"normal",startsAt:"2026-12-17T17:30:00Z",arrivalWindowStart:null,arrivalWindowEnd:null,customerDisplayName:"Jordan Lee",serviceName:"Rental delivery",serviceAddress:"1200 Desert Ridge Rd, Phoenix",assignmentRole:"primary"}];
const owner={workspace,generatedAt:"2026-12-17T16:00:00Z",operational:{asOfDate:"2026-12-17",timezone:"America/Phoenix",jobsToday:empty?0:8,inProgressJobs:empty?0:3,unassignedJobs:empty?0:2,pendingBookings:empty?0:1,techniciansWorking:empty?0:4,todayJobs:[]},financial:null};
const bookings=empty?[]:[{id:"33333333-3333-4333-8333-333333333333",number:1042,status:"confirmed",startsAt:"2026-12-17T17:30:00Z",customer:"Jordan Lee",jobId:jobs[0].id},{id:"44444444-4444-4444-8444-444444444444",number:1043,status:"pending_payment",startsAt:"2026-12-18T18:00:00Z",customer:"Morgan Ruiz",jobId:null}];
const technician={workspace,generatedAt:owner.generatedAt,technician:{id:workspace.id,employeeId:workspace.id,displayName:"Alex Rivera"},currentJob:null,todayJobs:empty?[]:jobs,upcomingJobs:[]};
const noop=()=>{};
function Preview(){
 const {colors}=useAppTheme(),layout=defaultLayout(eligibleWidgets(workspace as any)).map(w=>
  w.id==="financial"&&(query.has("financial")||query.has("unavailable"))?{...w,visible:true}:w);
 const financial=query.has("financial")?{schemaVersion:1,available:true,timezone:"America/Phoenix",asOfDate:"2026-12-17",
  currency:"USD",collectedTodayCents:125000,collectedMonthCents:3850000,outstandingCents:740000,
  bookedMonthCents:5120000,confirmedMonthCount:42,upcoming30DayCents:null}:null;
 return <div style={{height:"100vh",display:"flex",flexDirection:"column",background:colors.background}}>
 <div style={{padding:"5px 14px",fontSize:10,color:colors.muted,background:colors.card}}>BROWSER PREVIEW · SAMPLE DATA</div>
 <div style={{flex:1,overflowY:"auto",display:"flex",flexDirection:"column"}}>
 <Screen>{edit?<DashboardEditor layout={layout} onChange={noop} onSave={noop} onCancel={noop} onDefault={noop} saving={false} error={query.has("offline")?"Saved on this device. Sync will resume when you reconnect.":null} conflict={query.has("conflict")}/>:tech?
 <TechnicianDashboard operationTypes={["delivery"]} equipmentSummaries={["12 folding chairs · 3 tables"]} data={technician as any} onWorkspace={noop} onJob={noop} clock={<DashboardClockPanel status={shift}><DashboardClockReadout duration={shift==="Clocked Out"?undefined:"2:36:00"} started={shift==="Clocked Out"?undefined:"7:00 AM"} breakDuration={shift==="On Break"?"0:12:00":undefined} today={shift==="Clocked Out"?"0:00:00":"2:36:00"} week="18:24:00">{shift==="Clocked In"?<DashboardButton label="Clock Out" onPress={noop}/>:null}<DashboardButton label={shift==="Clocked Out"?"Clock In":shift==="On Break"?"End Break":"Start Break"} primary onPress={noop}/></DashboardClockReadout><DashboardButton label="View My Timecards" onPress={noop}/></DashboardClockPanel>}/>:
 <OwnerDashboard financial={financial as any} displayName="Alex Rivera" data={owner as any} upcoming={bookings} upcomingLoading={false} upcomingError={false} truncated={false} layout={layout} onWorkspace={noop} onCreate={noop} onEdit={noop} onJob={noop} onSchedule={noop} onRetry={noop} canCreate/>}</Screen>
 </div><MobileTabBar tabs={destinations(workspace as any,tech?"technician":"office")} active={tech?"my-day":"home"} onSelect={noop}/>
 </div>;
}
createRoot(document.getElementById("root")!).render(<ThemeProvider><Preview/></ThemeProvider>);
