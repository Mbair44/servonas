import {StyleSheet,Text,View,SafeAreaView,Pressable} from "react-native";
import {useLocalSearchParams,useRouter} from "expo-router";
import {useQuery} from "@tanstack/react-query";
import {useEffect,useMemo,useState} from "react";
import * as SecureStore from "expo-secure-store";
import {mobileJobs,mobileMe,ownerManagerHome,mobileDashboardBookings} from "../../../lib/api";
import {mobileMeQueryKey,tenantQueryKey} from "../../../lib/queryState";
import {AppHeader,EmptyState,ErrorState,JobCard,LoadingState,Screen} from "../../../components/mobile-ui";
import {DashboardEditor,OwnerDashboard} from "../../../components/dashboard-ui";
import {DashboardWorkspaceSelector} from "../../../components/dashboard-workspace-selector";
import {dashboardKey,defaultLayout,eligibleWidgets,readLayout,type Layout} from "../../../lib/dashboard-layout";
import {createThemedStyles} from "../../../components/theme-provider";

export default function OfficeHome(){
 const {businessId,view,filter}=useLocalSearchParams<{businessId:string;view?:string;filter?:string}>(),router=useRouter(),s=useStyles();
 const me=useQuery({queryKey:mobileMeQueryKey(),queryFn:({signal})=>mobileMe(signal),retry:1});
 const workspace=me.data?.workspaces.find(w=>w.id===businessId),eligible=!!workspace?.availableCapabilities.includes("operational_dashboard"),userId=me.data?.user.id;
 const [range,setRange]=useState<"today"|"upcoming"|"past">("today"),[scope,setScope]=useState<"all"|"assigned">("all");
 const validFilter=filter==="unassigned"||filter==="pending-bookings"?filter:undefined;
 const home=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"owner-home"),queryFn:({signal})=>ownerManagerHome(businessId,signal),enabled:!!userId&&eligible,retry:(n,e:any)=>![401,403,404].includes(e?.status)&&n<1});
 const upcoming=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"dashboard-bookings"),queryFn:({signal})=>mobileDashboardBookings(businessId,signal),enabled:!!userId&&eligible,retry:1});
 const schedule=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"jobs",`${validFilter?"today":range}:${validFilter?"all":scope}:${validFilter??"all"}`),queryFn:({signal})=>mobileJobs(businessId,validFilter?"today":range,signal,validFilter?"all":scope,validFilter),enabled:!!userId&&eligible&&view==="schedule",retry:1});
 const job=(jobId:string)=>router.push({pathname:"/jobs/[businessId]/[jobId]",params:{businessId,jobId}});
 if(me.isLoading||home.isLoading&&eligible)return <SafeAreaView style={s.safe}><LoadingState/></SafeAreaView>;
 if(me.isError||home.isError||!eligible||!home.data||!userId)return <SafeAreaView style={s.safe}><Screen><AppHeader title="Office dashboard" onSettings={()=>router.replace("/")}/><ErrorState message={!eligible?"Office access is unavailable for this workspace.":"Unable to load the dashboard."} onRetry={()=>{void me.refetch();void home.refetch();}}/></Screen></SafeAreaView>;
 if(view==="schedule")return <SafeAreaView style={s.safe}><Screen refreshing={schedule.isFetching} onRefresh={()=>void schedule.refetch()}>
 <AppHeader title={validFilter==="unassigned"?"Unassigned jobs":validFilter==="pending-bookings"?"Pending bookings":range==="today"?"Today’s schedule":range==="upcoming"?"Upcoming jobs":"Past jobs"} subtitle={workspace!.displayName}/>
 <Pressable accessibilityRole="button" onPress={()=>router.replace({pathname:"/office/[businessId]",params:{businessId}})}><Text style={s.link}>Back to dashboard</Text></Pressable>
 {!validFilter?<><View style={s.tabs}>{(["today","upcoming","past"] as const).map(r=><Pressable key={r} accessibilityRole="button" onPress={()=>setRange(r)} style={[s.tab,range===r&&s.selected]}><Text style={range===r?s.selectedText:s.linkText}>{r[0].toUpperCase()+r.slice(1)}</Text></Pressable>)}</View>
 {workspace?.technicianEligible?<View style={s.tabs}>{(["all","assigned"] as const).map(v=><Pressable key={v} accessibilityRole="button" onPress={()=>setScope(v)} style={[s.tab,scope===v&&s.selected]}><Text style={scope===v?s.selectedText:s.linkText}>{v==="all"?"All jobs":"Assigned to me"}</Text></Pressable>)}</View>:null}</>:null}
 {schedule.isLoading?<LoadingState/>:schedule.isError?<ErrorState message="Unable to load this schedule." onRetry={()=>void schedule.refetch()}/>:schedule.data?.items.length?schedule.data.items.map(j=><JobCard key={j.id} job={j} timezone={schedule.data!.timezone} onPress={()=>job(j.id)}/>):<EmptyState title="No matching jobs" detail="There are no matching jobs for this business day."/>}
 {schedule.data?.truncated?<Text style={s.link}>Showing the first 100 matching jobs.</Text>:null}</Screen></SafeAreaView>;
 return <SafeAreaView style={s.safe}><Screen refreshing={home.isFetching||upcoming.isFetching} onRefresh={()=>{void home.refetch();void upcoming.refetch();}}>
 <OwnerContent key={`${userId}:${businessId}`} userId={userId} displayName={me.data?.user.displayName} data={home.data} upcoming={upcoming.data} upcomingLoading={upcoming.isLoading} upcomingError={upcoming.isError} onRetry={()=>void upcoming.refetch()} onJob={job}
 onCreate={()=>router.push({pathname:"/(office)/bookings/[businessId]/new",params:{businessId}} as never)}
 onSchedule={f=>router.push({pathname:"/office/[businessId]",params:{businessId,view:"schedule",...(f==="today"?{}:{filter:f==="pending"?"pending-bookings":"unassigned"})}})}/>
 </Screen></SafeAreaView>;
}
function OwnerContent({userId,displayName,data,upcoming,upcomingLoading,upcomingError,onRetry,onJob,onCreate,onSchedule}:{userId:string;displayName?:string|null;data:NonNullable<ReturnType<typeof ownerManagerHome> extends Promise<infer T>?T:never>;upcoming?:Awaited<ReturnType<typeof mobileDashboardBookings>>;upcomingLoading:boolean;upcomingError:boolean;onRetry:()=>void;onJob:(id:string)=>void;onCreate:()=>void;onSchedule:(f:"today"|"pending"|"unassigned")=>void}){
 const eligible=useMemo(()=>eligibleWidgets(data.workspace),[data.workspace]),key=dashboardKey(userId,data.workspace.id);
 const [layout,setLayout]=useState<Layout>(()=>defaultLayout(eligible)),[draft,setDraft]=useState<Layout|null>(null),[ready,setReady]=useState(false),[switching,setSwitching]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState<string|null>(null);
 useEffect(()=>{let live=true;void SecureStore.getItemAsync(key).then(raw=>{if(live)setLayout(readLayout(raw,eligible));}).catch(()=>{if(live)setError("Saved layout could not be loaded. Defaults are shown.");}).finally(()=>{if(live)setReady(true);});return()=>{live=false;};},[key,eligible]);
 const save=async()=>{if(!draft||saving)return;const safe=readLayout(JSON.stringify(draft),eligible);setSaving(true);setError(null);
 try{await SecureStore.setItemAsync(key,JSON.stringify(safe));setLayout(safe);setDraft(null);}catch{setError("Could not save your layout. Please try again.");}finally{setSaving(false);}};
 return <>{draft?<DashboardEditor layout={readLayout(JSON.stringify(draft),eligible)} onChange={setDraft} onDefault={()=>setDraft(defaultLayout(eligible))} onCancel={()=>{setDraft(null);setError(null);}} onSave={()=>void save()} saving={saving} error={error}/>:
 <OwnerDashboard displayName={displayName} data={data} upcoming={upcoming?.items??[]} upcomingLoading={upcomingLoading} upcomingError={upcomingError} truncated={!!upcoming?.truncated} layout={readLayout(JSON.stringify(layout),eligible)} onWorkspace={()=>setSwitching(true)} onCreate={onCreate} canCreate={["owner","admin","manager"].includes(data.workspace.membershipRole)} onEdit={()=>{if(ready){setError(null);setDraft(readLayout(JSON.stringify(layout),eligible));}}} onJob={onJob} onSchedule={onSchedule} onRetry={onRetry}/>}
 <DashboardWorkspaceSelector visible={switching} onClose={()=>setSwitching(false)}/></>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({safe:{flex:1,backgroundColor:c.background},link:{color:c.blue,fontWeight:"700",minHeight:48},tabs:{flexDirection:"row",gap:8},tab:{flex:1,minHeight:48,alignItems:"center",justifyContent:"center",borderRadius:12,backgroundColor:c.card,borderColor:c.border,borderWidth:1},selected:{backgroundColor:c.primarySurface},selectedText:{color:c.onPrimarySurface,fontWeight:"700"},linkText:{color:c.blue,fontWeight:"700"}}));
