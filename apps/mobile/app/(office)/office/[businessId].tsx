import {StyleSheet,Text,View,SafeAreaView,Pressable,AppState} from "react-native";
import {useLocalSearchParams,useRouter} from "expo-router";
import {useQuery} from "@tanstack/react-query";
import {useEffect,useMemo,useState} from "react";

import {mobileJobs,mobileMe,ownerManagerHome,mobileDashboardBookings,mobileDashboardFinancials,mobileDashboardTechnicians} from "../../../lib/api";
import {mobileMeQueryKey,tenantQueryKey} from "../../../lib/queryState";
import {AppHeader,EmptyState,ErrorState,JobCard,LoadingState,Screen} from "../../../components/mobile-ui";
import {DashboardButton,DashboardEditor,DashboardNotice,OwnerDashboard} from "../../../components/dashboard-ui";
import {TechnicianAssignmentSheet,type AssignmentEntry} from "../../../components/technician-assignment-sheet";
import {DashboardWorkspaceSelector} from "../../../components/dashboard-workspace-selector";
import {defaultLayout,eligibleWidgets,readLayout,type Layout} from "../../../lib/dashboard-layout";
import {useNavigation} from "../../../components/navigation-provider";
import {financialDashboardEnabled,visibleFinancialDashboard} from "../../../lib/dashboard-financial-access";
import {useDashboardPreferences} from "../../../lib/use-dashboard-preferences";
import {createThemedStyles} from "../../../components/theme-provider";

export default function OfficeHome(){
 const {businessId,view,filter}=useLocalSearchParams<{businessId:string;view?:string;filter?:string}>(),router=useRouter(),s=useStyles();
 const me=useQuery({queryKey:mobileMeQueryKey(),queryFn:({signal})=>mobileMe(signal),retry:1});
 const workspace=me.data?.workspaces.find(w=>w.id===businessId),eligible=!!workspace?.availableCapabilities.includes("operational_dashboard"),userId=me.data?.user.id;
 const [range,setRange]=useState<"today"|"upcoming"|"past">("today"),[scope,setScope]=useState<"all"|"assigned">("all");
 const [assignment,setAssignment]=useState<AssignmentEntry|null>(null);
 const validFilter=filter==="unassigned"||filter==="pending-bookings"?filter:undefined;
 const home=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"owner-home"),queryFn:({signal})=>ownerManagerHome(businessId,signal),enabled:!!userId&&eligible,retry:(n,e:any)=>![401,403,404].includes(e?.status)&&n<1});
 const upcoming=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"dashboard-bookings"),queryFn:({signal})=>mobileDashboardBookings(businessId,signal),enabled:!!userId&&eligible,retry:1});
 const schedule=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"jobs",`${validFilter?"today":range}:${validFilter?"all":scope}:${validFilter??"all"}`),queryFn:({signal})=>mobileJobs(businessId,validFilter?"today":range,signal,validFilter?"all":scope,validFilter),enabled:!!userId&&eligible&&view==="schedule",retry:1});
 const refetchMe=me.refetch,refetchHome=home.refetch,refetchUpcoming=upcoming.refetch;
 useEffect(()=>{
  const listener=AppState.addEventListener("change",state=>{if(state==="active"){void refetchMe();if(eligible){void refetchHome();void refetchUpcoming();}}});
  return()=>listener.remove();
 },[eligible,refetchMe,refetchHome,refetchUpcoming]);
 const job=(jobId:string)=>router.push({pathname:"/jobs/[businessId]/[jobId]",params:{businessId,jobId}});
 if(me.isLoading||home.isLoading&&eligible)return <SafeAreaView style={s.safe}><LoadingState/></SafeAreaView>;
 if(me.isError||home.isError||!eligible||!home.data||!userId)return <SafeAreaView style={s.safe}><Screen><AppHeader title="Office dashboard" onSettings={()=>router.replace({pathname:"/",params:{section:"more"}})}/><ErrorState message={!eligible?"Office access is unavailable for this workspace.":"Unable to load the dashboard."} onRetry={()=>{void me.refetch();void home.refetch();}}/></Screen></SafeAreaView>;
 if(view==="schedule")return <SafeAreaView style={s.safe}><Screen refreshing={schedule.isFetching} onRefresh={()=>void schedule.refetch()}>
 <AppHeader title={validFilter==="unassigned"?"Unassigned jobs":validFilter==="pending-bookings"?"Pending bookings":range==="today"?"Today’s schedule":range==="upcoming"?"Upcoming jobs":"Past jobs"} subtitle={workspace!.displayName}/>
 <Pressable accessibilityRole="button" onPress={()=>router.replace({pathname:"/office/[businessId]",params:{businessId}})}><Text style={s.link}>Back to dashboard</Text></Pressable>
 {!validFilter?<><View style={s.tabs}>{(["today","upcoming","past"] as const).map(r=><Pressable key={r} accessibilityRole="button" onPress={()=>setRange(r)} style={[s.tab,range===r&&s.selected]}><Text style={range===r?s.selectedText:s.linkText}>{r[0].toUpperCase()+r.slice(1)}</Text></Pressable>)}</View>
 {workspace?.technicianEligible?<View style={s.tabs}>{(["all","assigned"] as const).map(v=><Pressable key={v} accessibilityRole="button" onPress={()=>setScope(v)} style={[s.tab,scope===v&&s.selected]}><Text style={scope===v?s.selectedText:s.linkText}>{v==="all"?"All jobs":"Assigned to me"}</Text></Pressable>)}</View>:null}</>:null}
 {schedule.isLoading?<LoadingState/>:schedule.isError?<ErrorState message="Unable to load this schedule." onRetry={()=>void schedule.refetch()}/>:schedule.data?.items.length?schedule.data.items.map(j=><View key={j.id}><JobCard job={j} timezone={schedule.data!.timezone} onPress={()=>job(j.id)}/>{["owner","admin","manager"].includes(workspace?.membershipRole??"")?<Pressable accessibilityRole="button" onPress={()=>setAssignment({jobId:j.id,target:"job"})}><Text style={s.link}>Assign technician</Text></Pressable>:null}</View>):<EmptyState title="No matching jobs" detail="There are no matching jobs for this business day."/>}
 <TechnicianAssignmentSheet entry={assignment} businessId={businessId} userId={userId} onClose={()=>setAssignment(null)}/>
 {schedule.data?.truncated?<Text style={s.link}>Showing the first 100 matching jobs.</Text>:null}</Screen></SafeAreaView>;
 return <SafeAreaView style={s.safe}><Screen refreshing={home.isFetching||upcoming.isFetching} onRefresh={()=>{void home.refetch();void upcoming.refetch();}}>
 <TechnicianAssignmentSheet entry={assignment} businessId={businessId} userId={userId} onClose={()=>setAssignment(null)}/>
 <OwnerContent onAssign={["owner","admin","manager"].includes(workspace?.membershipRole??"")?jobId=>setAssignment({jobId,target:"job"}):undefined} key={`${userId}:${businessId}`} userId={userId} displayName={me.data?.user.displayName} data={home.data} upcoming={upcoming.data} upcomingLoading={upcoming.isLoading} upcomingError={upcoming.isError} onRetry={()=>void upcoming.refetch()} onJob={job}
 onCreate={()=>router.push({pathname:"/(office)/bookings/[businessId]/new",params:{businessId}} as never)}
 onSchedule={f=>router.push({pathname:"/office/[businessId]",params:{businessId,view:"schedule",...(f==="today"?{}:{filter:f==="pending"?"pending-bookings":"unassigned"})}})}/>
 </Screen></SafeAreaView>;
}
function OwnerContent({onAssign,userId,displayName,data,upcoming,upcomingLoading,upcomingError,onRetry,onJob,onCreate,onSchedule}:{onAssign?:(id:string)=>void;userId:string;displayName?:string|null;data:NonNullable<ReturnType<typeof ownerManagerHome> extends Promise<infer T>?T:never>;upcoming?:Awaited<ReturnType<typeof mobileDashboardBookings>>;upcomingLoading:boolean;upcomingError:boolean;onRetry:()=>void;onJob:(id:string)=>void;onCreate:()=>void;onSchedule:(f:"today"|"pending"|"unassigned")=>void}){
 const routerForFailures=useRouter();
 const eligible=useMemo(()=>eligibleWidgets(data.workspace),[data.workspace]);
 const {state,controller}=useDashboardPreferences(userId,data.workspace.id,eligible);
 const {retry}=useNavigation();
 const canReadFinancials=financialDashboardEnabled(data.workspace,state.layout,state.eligible);
 const financialScope=canReadFinancials?`${userId}:${data.workspace.id}:${data.workspace.membershipRole}`:null;
 const [verifiedScope,setVerifiedScope]=useState<string|null>(null);
 const canReadTechnicians=["owner","admin"].includes(data.workspace.membershipRole);
 const technicians=useQuery({queryKey:tenantQueryKey(userId,data.workspace.id,"dashboard-technicians",data.workspace.membershipRole),
  queryFn:({signal})=>mobileDashboardTechnicians(data.workspace.id,signal),enabled:canReadTechnicians,
  staleTime:0,gcTime:0,refetchOnMount:"always",refetchInterval:30000,retry:false});
 const financial=useQuery({queryKey:tenantQueryKey(userId,data.workspace.id,"dashboard-financials",data.workspace.membershipRole),
  queryFn:({signal})=>mobileDashboardFinancials(data.workspace.id,userId,signal),
  enabled:canReadFinancials,staleTime:0,gcTime:0,refetchOnMount:"always",refetchInterval:30000,retry:false});
 const refetchFinancial=financial.refetch;
 useEffect(()=>{
  let live=true;
  const verify=()=>{
   if(financialScope)void refetchFinancial().then(result=>{
    if(live)setVerifiedScope(result.isSuccess&&!result.isError?financialScope:null);
   });
  };
  setVerifiedScope(null);
  if(AppState.currentState!=="background"&&AppState.currentState!=="inactive")verify();
  const listener=AppState.addEventListener("change",value=>{
   setVerifiedScope(null);
   if(value==="active")verify();
  });
  return()=>{live=false;listener.remove();};
 },[financialScope,refetchFinancial]);
 const financialData=visibleFinancialDashboard(canReadFinancials,!!financialScope&&verifiedScope===financialScope,financial);
 const [draft,setDraft]=useState<Layout|null>(null),[switching,setSwitching]=useState(false);
 const effective=eligible.filter(id=>state.eligible.includes(id));
 const signature=effective.join(",");
 useEffect(()=>{setDraft(null);},[signature]);
 const save=async()=>{if(!draft)return;const safe=readLayout(JSON.stringify(draft),effective);if(await controller.save(safe))setDraft(null);};
 const resolve=async(choice:"server"|"mine")=>{await controller.resolve(choice);if(!controller.getSnapshot().conflict)setDraft(null);};
 const conflict=state.conflict?<View>
  <Text accessibilityRole="alert">Dashboard changes conflict with another device. Choose which version to keep.</Text>
  <DashboardButton label="Use cloud version" disabled={state.busy} onPress={()=>void resolve("server")}/>
  <DashboardButton label="Keep my changes" disabled={state.busy} onPress={()=>void resolve("mine")}/>
 </View>:null;
 if(state.revoked)return <DashboardNotice title="Dashboard access changed" detail="Refresh your workspace access to continue." onRetry={()=>void retry()}/>;
 return <>{conflict}
 {financialData&&canReadFinancials?<DashboardButton label="Payment failures" icon="alert" onPress={()=>routerForFailures.push({pathname:"/(office)/payment-failures/[businessId]" as never,params:{businessId:data.workspace.id}} as never)}/>:null}
 {draft?<DashboardEditor layout={readLayout(JSON.stringify(draft),effective)} onChange={setDraft} onDefault={()=>setDraft(defaultLayout(effective))} onCancel={()=>setDraft(null)} onSave={()=>void save()} saving={state.busy} error={state.error} conflict={!!state.conflict} dirty={JSON.stringify(readLayout(JSON.stringify(draft),effective))!==JSON.stringify(readLayout(JSON.stringify(state.layout),effective))}/>:
 <>
 {state.error?<Text accessibilityLiveRegion="polite">{state.error}</Text>:state.pending?<Text>Changes waiting to sync.</Text>:null}
 <OwnerDashboard onAssign={onAssign} techniciansClockedIn={canReadTechnicians&&!technicians.isError?technicians.data?.techniciansClockedIn??null:null} showTechniciansClockedIn={canReadTechnicians} displayName={displayName} financial={financialData} data={data} upcoming={upcoming?.items??[]} upcomingLoading={upcomingLoading} upcomingError={upcomingError} truncated={!!upcoming?.truncated} layout={readLayout(JSON.stringify(state.layout),effective)} onWorkspace={()=>setSwitching(true)} onCreate={onCreate} canCreate={["owner","admin","manager"].includes(data.workspace.membershipRole)} onEdit={()=>{if(!state.loading&&!state.revoked&&!state.conflict)setDraft(readLayout(JSON.stringify(state.layout),effective));}} onJob={onJob} onSchedule={onSchedule} onRetry={onRetry}/>
 </>}
 <DashboardWorkspaceSelector visible={switching} onClose={()=>setSwitching(false)}/></>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({safe:{flex:1,backgroundColor:c.background},link:{color:c.blue,fontWeight:"700",minHeight:48},tabs:{flexDirection:"row",gap:8},tab:{flex:1,minHeight:48,alignItems:"center",justifyContent:"center",borderRadius:12,backgroundColor:c.card,borderColor:c.border,borderWidth:1},selected:{backgroundColor:c.primarySurface},selectedText:{color:c.onPrimarySurface,fontWeight:"700"},linkText:{color:c.blue,fontWeight:"700"}}));
