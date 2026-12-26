import {capturePunchLocation} from "../../../lib/punch-location";
import {StyleSheet,Text,View,SafeAreaView,ActivityIndicator,Alert,AppState,Pressable} from "react-native";
import {createThemedStyles,useAppTheme} from "../../../components/theme-provider";
import {useLocalSearchParams,useRouter} from "expo-router";
import {useMutation,useQuery} from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import {useEffect,useRef,useState} from "react";
import {mobileAssignedOperations,mobileDashboardContext,mobileClockIn,mobileClockOut,mobileEndBreak,mobileJobs,mobileMe,mobileStartBreak,mobileTimekeeping,technicianHome} from "../../../lib/api";
import {mobileMeQueryKey,tenantQueryKey} from "../../../lib/queryState";
import {AppHeader,EmptyState,ErrorState,JobCard,LoadingState,Screen} from "../../../components/mobile-ui";
import {TechnicianDashboard,DashboardClockPanel,DashboardClockReadout} from "../../../components/dashboard-ui";
import {payableHoursLabel} from "../../../lib/dashboard-presentation";
import {nextAssignedJob} from "../../../lib/dashboard-layout";
import {DashboardWorkspaceSelector} from "../../../components/dashboard-workspace-selector";

export default function TechnicianHome(){
 const s=useStyles(),{businessId,view}=useLocalSearchParams<{businessId:string;view?:string}>(),router=useRouter();
 const [range,setRange]=useState<"today"|"upcoming"|"past">("today"),[switching,setSwitching]=useState(false);
 const me=useQuery({queryKey:mobileMeQueryKey(),queryFn:({signal})=>mobileMe(signal),retry:1});
 const eligible=!!me.data?.workspaces.find(w=>w.id===businessId)?.technicianEligible,userId=me.data?.user.id;
 const home=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"technician-home"),queryFn:({signal})=>technicianHome(businessId,signal),enabled:!!userId&&eligible,retry:(n,e:any)=>![401,403,404].includes(e?.status)&&n<1});
 const jobs=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"jobs",range),queryFn:({signal})=>mobileJobs(businessId,range,signal,"assigned"),enabled:!!userId&&eligible&&view==="jobs",retry:1});
 const extraOperations=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"assigned-operations",range),queryFn:({signal})=>mobileAssignedOperations(businessId,range,signal),enabled:!!userId&&eligible&&view==="jobs",retry:false});
 const clock=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"timekeeping"),queryFn:({signal})=>mobileTimekeeping(businessId,signal),enabled:!!userId&&eligible&&view!=="jobs",retry:1});
 const refetchClock=clock.refetch;
 useEffect(()=>{const sub=AppState.addEventListener("change",state=>{if(state==="active"&&eligible&&view!=="jobs")void refetchClock();});return()=>sub.remove();},[eligible,view,refetchClock]);
 const next=home.data?nextAssignedJob(home.data.currentJob,home.data.todayJobs,home.data.upcomingJobs):null;
 const operation=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"dashboard-context",next?.id??"none"),queryFn:({signal})=>mobileDashboardContext(businessId,next!.id,signal),enabled:!!userId&&eligible&&!!next&&view!=="jobs",retry:1});
 const go=(jobId:string)=>router.push({pathname:"/jobs/[businessId]/[jobId]",params:{businessId,jobId}});
 if(me.isLoading||home.isLoading&&eligible)return <SafeAreaView style={s.safe}><LoadingState/></SafeAreaView>;
 if(me.isError||home.isError||!eligible||!home.data)return <SafeAreaView style={s.safe}><Screen><AppHeader title="My day" onSettings={()=>router.replace({pathname:"/",params:{section:"more"}})}/><ErrorState message={!eligible?"Technician access is unavailable.":"Unable to load your dashboard."} onRetry={()=>{void me.refetch();void home.refetch();}}/></Screen></SafeAreaView>;
 return <SafeAreaView style={s.safe}><Screen refreshing={home.isFetching||jobs.isFetching||clock.isFetching} onRefresh={()=>{void home.refetch();if(view==="jobs"){void jobs.refetch();void extraOperations.refetch();}else void clock.refetch();}}>
 {view==="jobs"?<>
 <AppHeader title="Jobs" subtitle={home.data.workspace.displayName} onSettings={()=>setSwitching(true)}/>
 <View style={s.tabs}>{(["today","upcoming","past"] as const).map(value=><Pressable key={value} accessibilityRole="button" onPress={()=>setRange(value)} style={[s.tab,range===value&&s.selectedTab]}><Text style={[s.tabText,range===value&&s.selectedTabText]}>{value[0].toUpperCase()+value.slice(1)}</Text></Pressable>)}</View>
 {jobs.isLoading?<LoadingState/>:jobs.isError?<ErrorState message="Unable to load jobs." onRetry={()=>void jobs.refetch()}/>:jobs.data?.items.length?jobs.data.items.map(job=><JobCard key={job.id} job={job} timezone={jobs.data!.timezone} onPress={()=>go(job.id)}/>):<EmptyState title={`No ${range} jobs`} detail="There are no assigned jobs in this period."/>}
 {jobs.data?.truncated?<Text style={s.notice}>Showing the first 100 jobs.</Text>:null}
 {extraOperations.isError?<ErrorState message="Assigned rental operations could not be loaded." onRetry={()=>void extraOperations.refetch()}/>:null}
 {extraOperations.data?.items.map(op=><Pressable key={op.id} accessibilityRole="button" style={s.notice}
  onPress={()=>router.push({pathname:"/(protected)/rental-operations/[businessId]/[operationId]",params:{businessId,operationId:op.id}} as never)}>
  <Text style={s.sectionTitle}>{op.type==="delivery"?"Delivery":"Pickup"} · Booking #{op.number}</Text>
  <Text style={s.notice}>{op.customer} · {op.status.replaceAll("_"," ")}{op.startsAt?" · "+new Intl.DateTimeFormat("en-US",{timeZone:extraOperations.data!.timezone,dateStyle:"medium",timeStyle:"short"}).format(new Date(op.startsAt)):""}</Text>
 </Pressable>)}
 {extraOperations.data?.truncated?<Text style={s.notice}>More operations may be available. Contact the office.</Text>:null}
 </>:<TechnicianDashboard operationTypes={operation.data?.operationTypes} equipmentSummaries={operation.data?.equipmentSummaries} data={home.data} onWorkspace={()=>setSwitching(true)} onJob={go} clock={<TimeClockCard businessId={businessId} userId={userId!} router={router} data={clock.data} loading={clock.isLoading} error={clock.isError?(clock.error as Error).message:null} onRefresh={()=>clock.refetch()}/>}/>}
 <DashboardWorkspaceSelector visible={switching} onClose={()=>setSwitching(false)}/>
 </Screen></SafeAreaView>;
}
function durationLabel(seconds:number){const safe=Math.max(0,Math.floor(seconds)),hours=Math.floor(safe/3600),minutes=Math.floor((safe%3600)/60),remaining=safe%60;return `${hours}:${String(minutes).padStart(2,"0")}:${String(remaining).padStart(2,"0")}`;}
function timeLabel(value:string,timeZone:string|null){return new Intl.DateTimeFormat(undefined,{timeZone:timeZone??undefined,hour:"numeric",minute:"2-digit"}).format(new Date(value));}
type PunchOperation="clock-in"|"clock-out"|"start-break-paid"|"start-break-unpaid"|"end-break";
function TimeClockCard({businessId,userId,router,data,loading,error,onRefresh}:{businessId:string;userId:string;router:ReturnType<typeof useRouter>;data?:Awaited<ReturnType<typeof mobileTimekeeping>>;loading:boolean;error:string|null;onRefresh:()=>Promise<unknown>}){
 const styles=useStyles();

  const [now,setNow]=useState(()=>Date.now());
  const requestIds=useRef<Partial<Record<PunchOperation,string>>>({}),contextRef=useRef("");
  const refreshRef=useRef(onRefresh),context=`${businessId}:${userId}`;
  refreshRef.current=onRefresh;
  useEffect(()=>{const interval=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(interval);},[]);
  const punch=useMutation({retry:false,mutationFn:async({operation,requestId}:{operation:PunchOperation;requestId:string;context:string})=>{
    if(operation==="clock-in")return mobileClockIn(businessId,requestId,data?.capturePunchLocation?await capturePunchLocation():undefined);
    if(operation==="clock-out")return mobileClockOut(businessId,requestId,data?.capturePunchLocation?await capturePunchLocation():undefined);
    if(operation==="start-break-paid")return mobileStartBreak(businessId,requestId,true);
    if(operation==="start-break-unpaid")return mobileStartBreak(businessId,requestId,false);
    return mobileEndBreak(businessId,requestId);
  },onSuccess:async(_result,variables)=>{if(contextRef.current!==variables.context)return;delete requestIds.current[variables.operation];await refreshRef.current();}});
  const resetPunch=punch.reset;
  useEffect(()=>{contextRef.current=context;requestIds.current={};resetPunch();},[context,resetPunch]);
  const submit=(operation:PunchOperation)=>{if(punch.isPending)return;const requestId=requestIds.current[operation]??Crypto.randomUUID();requestIds.current[operation]=requestId;punch.mutate({operation,requestId,context});};
  const chooseBreak=()=>Alert.alert("Start break","Choose how this break should be recorded.",[{text:"Cancel",style:"cancel"},{text:"Unpaid",onPress:()=>submit("start-break-unpaid")},{text:"Paid",onPress:()=>submit("start-break-paid")}]);
  if(!loading&&!error&&(!data||!data.enabled||!data.eligible))return null;
  if(loading)return <View style={styles.clockCard}><Text style={styles.clockTitle}>Time Clock</Text><Text style={styles.clockMuted}>Loading your time clock…</Text></View>;
  if(error)return <View style={styles.clockCard}><Text style={styles.clockTitle}>Time Clock</Text><Text style={styles.clockError}>Unable to load time clock.</Text><Pressable accessibilityRole="button" onPress={()=>void onRefresh()} style={styles.clockRetry}><Text style={styles.clockRetryText}>Try again</Text></Pressable></View>;
  const shiftSeconds=data!.currentShift?Math.floor((now-new Date(data!.currentShift.startedAt).getTime())/1000):0;
  const breakSeconds=data!.activeBreak?Math.floor((now-new Date(data!.activeBreak.startedAt).getTime())/1000):0;
  const status=data!.activeBreak?"On Break":data!.currentShift?"Clocked In":"Clocked Out";
  return <DashboardClockPanel status={status}>
    <DashboardClockReadout duration={data!.currentShift?durationLabel(shiftSeconds):undefined}
      started={data!.currentShift?timeLabel(data!.currentShift.startedAt,data!.timeZone):undefined}
      breakDuration={data!.activeBreak?durationLabel(breakSeconds):undefined}
      today={payableHoursLabel(data!.todayPayableSeconds)} week={payableHoursLabel(data!.workweek.regularSeconds+data!.workweek.overtimeSeconds)}>
    {punch.isError&&punch.variables?.context===context?<Text accessibilityLiveRegion="polite" style={styles.clockError}>{punch.error instanceof Error?punch.error.message:"Your punch was not recorded. Try again."}</Text>:null}
    <View style={styles.clockControls}>{status==="Clocked Out"?<ClockButton label="Clock In" prominent pending={punch.isPending} onPress={()=>submit("clock-in")}/>:status==="On Break"?<ClockButton label="End Break" prominent pending={punch.isPending} onPress={()=>submit("end-break")}/>:<><ClockButton label="Clock Out" pending={punch.isPending} onPress={()=>submit("clock-out")}/><ClockButton label="Start Break" prominent pending={punch.isPending} onPress={chooseBreak}/></>}</View>
    </DashboardClockReadout>
    <Pressable accessibilityRole="button" accessibilityLabel="View My Timecards" onPress={()=>router.push({pathname:"/(technician)/timecards/[businessId]",params:{businessId}})}><Text style={styles.clockTimecardsLink}>View My Timecards</Text></Pressable>
  </DashboardClockPanel>;
}
function ClockButton({label,prominent,pending,onPress}:{label:string;prominent?:boolean;pending:boolean;onPress:()=>void}){
 const styles=useStyles(); const {colors}=useAppTheme();
return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={pending} onPress={onPress} style={[styles.clockControl,prominent&&styles.clockControlPrimary,pending&&styles.clockControlDisabled]}>{pending?<ActivityIndicator color={prominent?"#fff":colors.navy}/>:<Text style={[styles.clockControlText,prominent&&styles.clockControlTextPrimary]}>{label}</Text>}</Pressable>;}
const useStyles=createThemedStyles((colors)=>StyleSheet.create({safe:{flex:1,backgroundColor:colors.background},sectionTitle:{fontSize:20,fontWeight:"800" as const,color:colors.navy,marginTop:4},notice:{fontSize:14,lineHeight:20,color:colors.muted,backgroundColor:colors.softBlue,borderRadius:10,padding:12},tabs:{flexDirection:"row" as const,gap:8},tab:{flex:1,minHeight:42,alignItems:"center" as const,justifyContent:"center" as const,borderWidth:1,borderColor:colors.border,borderRadius:10,backgroundColor:colors.card},selectedTab:{backgroundColor:colors.blue,borderColor:colors.blue},tabText:{fontWeight:"800" as const,color:colors.navy},selectedTabText:{color:colors.onPrimary},group:{gap:10},groupTitle:{fontSize:16,fontWeight:"800" as const,color:colors.muted},clockCard:{backgroundColor:colors.card,borderWidth:1,borderColor:colors.border,borderRadius:16,padding:16,gap:8},clockHeading:{flexDirection:"row" as const,alignItems:"center" as const,justifyContent:"space-between" as const,gap:8},clockTitle:{fontSize:18,fontWeight:"800" as const,color:colors.navy},clockBadge:{paddingHorizontal:9,paddingVertical:4,borderRadius:99,backgroundColor:colors.softBlue},clockBadgeActive:{backgroundColor:colors.successSurface},clockBadgeText:{fontSize:12,fontWeight:"800" as const,color:colors.blue},clockBadgeTextActive:{color:colors.success},clockDuration:{fontSize:27,fontWeight:"800" as const,color:colors.navy},clockDurationLabel:{fontSize:14,fontWeight:"700" as const,color:colors.muted},clockMuted:{fontSize:14,color:colors.muted},clockBreak:{fontSize:14,fontWeight:"700" as const,color:colors.blue},clockMetrics:{flexDirection:"row" as const,gap:24,marginTop:4},clockMetricValue:{fontSize:17,fontWeight:"800" as const,color:colors.navy},clockMetricLabel:{fontSize:12,fontWeight:"600" as const,color:colors.muted,marginTop:2},clockTimecardsLink:{fontWeight:"800" as const,color:colors.blue,paddingVertical:5},clockControls:{flexDirection:"row" as const,flexWrap:"wrap" as const,gap:8,marginTop:4},clockControl:{flex:1,minWidth:112,minHeight:48,alignItems:"center" as const,justifyContent:"center" as const,borderWidth:1,borderColor:colors.border,borderRadius:10,backgroundColor:colors.background},clockControlPrimary:{backgroundColor:colors.blue,borderColor:colors.blue},clockControlDisabled:{opacity:.55},clockControlText:{fontWeight:"800" as const,color:colors.navy},clockControlTextPrimary:{color:colors.onPrimary},clockError:{fontSize:14,color:colors.danger},clockRetry:{alignSelf:"flex-start" as const,paddingVertical:5},clockRetryText:{fontWeight:"800" as const,color:colors.blue}}));
