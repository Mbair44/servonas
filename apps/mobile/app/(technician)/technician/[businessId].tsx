import {StyleSheet} from "react-native";
import {createThemedStyles,useAppTheme} from "../../../components/theme-provider";
import {ActivityIndicator,Alert,AppState,Pressable,SafeAreaView,Text,View} from "react-native";
// The group keeps technician-only routes separate without changing the public path.
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { mobileClockIn, mobileClockOut, mobileEndBreak, mobileJobs, mobileMe, mobileStartBreak, mobileTimekeeping, technicianHome } from "../../../lib/api";
import { mobileMeQueryKey, tenantQueryKey } from "../../../lib/queryState";
import {AppHeader,EmptyState,ErrorState,JobCard,LoadingState,Screen} from "../../../components/mobile-ui";

export default function TechnicianHome(){
 const styles=useStyles();

  const {businessId,view}=useLocalSearchParams<{businessId:string;view?:string}>(),router=useRouter();
  const [range,setRange]=useState<"today"|"upcoming"|"past">("today");
  const me=useQuery({queryKey:mobileMeQueryKey(),queryFn:({signal})=>mobileMe(signal),retry:1});
  const workspace=me.data?.workspaces.find(item=>item.id===businessId), eligible=!!workspace?.technicianEligible;
  const home=useQuery({queryKey:tenantQueryKey(me.data?.user.id??"pending",businessId,"technician-home"),queryFn:({signal})=>technicianHome(businessId,signal),enabled:!!businessId&&!!me.data?.user.id&&eligible,retry:(attempt,error:any)=>error?.status===401||error?.status===403||error?.status===404?false:attempt<1});
  const jobs=useQuery({queryKey:tenantQueryKey(me.data?.user.id??"pending",businessId,"jobs",range),queryFn:({signal})=>mobileJobs(businessId,range,signal,"assigned"),enabled:!!businessId&&!!me.data?.user.id&&eligible,retry:1});
  const timekeeping=useQuery({queryKey:tenantQueryKey(me.data?.user.id??"pending",businessId,"timekeeping"),queryFn:({signal})=>mobileTimekeeping(businessId,signal),enabled:!!businessId&&!!me.data?.user.id&&eligible,retry:1});
  useEffect(()=>{const subscription=AppState.addEventListener("change",state=>{if(state==="active")void timekeeping.refetch();});return()=>subscription.remove();},[businessId,timekeeping.refetch]);
  const go=(jobId:string)=>router.push({pathname:"/jobs/[businessId]/[jobId]",params:{businessId,jobId}});
  if(me.isLoading||home.isLoading||jobs.isLoading)return <SafeAreaView style={styles.safe}><LoadingState/></SafeAreaView>;
  if(me.isError||home.isError||jobs.isError)return <SafeAreaView style={styles.safe}><Screen><AppHeader title="My jobs" onSettings={()=>router.replace("/")}/><ErrorState message={(jobs.error??home.error??me.error as Error)?.message??"Please check your connection."} onRetry={()=>{void me.refetch();void home.refetch();void jobs.refetch();}}/></Screen></SafeAreaView>;
  if(!eligible)return <SafeAreaView style={styles.safe}><Screen><AppHeader title="My jobs" onSettings={()=>router.replace("/")}/><ErrorState message="Technician access is unavailable for this workspace." onRetry={()=>router.replace("/")}/></Screen></SafeAreaView>;
  const data=home.data!, listed=jobs.data!,groups=listed.items.reduce<Record<string,typeof listed.items>>((result,job)=>{const key=job.startsAt?new Intl.DateTimeFormat(undefined,{timeZone:listed.timezone,weekday:"long",month:"short",day:"numeric"}).format(new Date(job.startsAt)):"Unscheduled";(result[key]??=[]).push(job);return result;},{});
  return <SafeAreaView style={styles.safe}><Screen refreshing={home.isFetching||jobs.isFetching||timekeeping.isFetching} onRefresh={()=>{void home.refetch();void jobs.refetch();void timekeeping.refetch();}}>
    <AppHeader title={view==="jobs"?"Jobs":"My Day"} subtitle={`${data.technician.displayName} · ${data.workspace.displayName}`} onSettings={()=>router.replace("/")}/>
    {view!=="jobs"&&<><TimeClockCard businessId={businessId} userId={me.data?.user.id??"pending"} router={router} data={timekeeping.data} loading={timekeeping.isLoading} error={timekeeping.isError?(timekeeping.error as Error).message:null} onRefresh={()=>timekeeping.refetch()}/>
    <Text style={styles.sectionTitle}>Current job</Text>
    {data.currentJob?<JobCard job={data.currentJob} timezone={listed.timezone} onPress={()=>go(data.currentJob!.id)}/>:<EmptyState title="No job in progress" detail="When you are en route or working on an assigned job, it will appear here."/>}
    </>}
    <View style={styles.tabs}>{(["today","upcoming","past"] as const).map(value=><Pressable key={value} onPress={()=>setRange(value)} style={[styles.tab,range===value&&styles.selectedTab]}><Text style={[styles.tabText,range===value&&styles.selectedTabText]}>{value[0].toUpperCase()+value.slice(1)}</Text></Pressable>)}</View>
    <Text style={styles.sectionTitle}>{range[0].toUpperCase()+range.slice(1)}</Text>
    {listed.truncated?<Text style={styles.notice}>Showing the first 100 {range} jobs. Refine this schedule in the web app.</Text>:null}
    {listed.items.length?(range==="today"?listed.items.map(job=><JobCard key={job.id} job={job} timezone={listed.timezone} onPress={()=>go(job.id)}/>):Object.entries(groups).map(([date,jobs])=><View key={date} style={styles.group}><Text style={styles.groupTitle}>{date}</Text>{jobs.map(job=><JobCard key={job.id} job={job} timezone={listed.timezone} onPress={()=>go(job.id)}/>)}</View>)):<EmptyState title={`No ${range} jobs`} detail={range==="upcoming"?"No assigned jobs are scheduled in the next 30 days.":range==="past"?"No assigned jobs were scheduled in the previous 30 days.":"Your assigned work for today is clear."}/>}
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
  const punch=useMutation({retry:false,mutationFn:async({operation,requestId,context:requestContext}:{operation:PunchOperation;requestId:string;context:string})=>{
    if(operation==="clock-in")return mobileClockIn(businessId,requestId);
    if(operation==="clock-out")return mobileClockOut(businessId,requestId);
    if(operation==="start-break-paid")return mobileStartBreak(businessId,requestId,true);
    if(operation==="start-break-unpaid")return mobileStartBreak(businessId,requestId,false);
    return mobileEndBreak(businessId,requestId);
  },onSuccess:async(_result,variables)=>{if(contextRef.current!==variables.context)return;delete requestIds.current[variables.operation];await refreshRef.current();}});
  useEffect(()=>{contextRef.current=context;requestIds.current={};punch.reset();},[context]);
  const submit=(operation:PunchOperation)=>{if(punch.isPending)return;const requestId=requestIds.current[operation]??Crypto.randomUUID();requestIds.current[operation]=requestId;punch.mutate({operation,requestId,context});};
  const chooseBreak=()=>Alert.alert("Start break","Choose how this break should be recorded.",[{text:"Cancel",style:"cancel"},{text:"Unpaid",onPress:()=>submit("start-break-unpaid")},{text:"Paid",onPress:()=>submit("start-break-paid")}]);
  if(!loading&&!error&&(!data||!data.enabled||!data.eligible))return null;
  if(loading)return <View style={styles.clockCard}><Text style={styles.clockTitle}>Time Clock</Text><Text style={styles.clockMuted}>Loading your time clock…</Text></View>;
  if(error)return <View style={styles.clockCard}><Text style={styles.clockTitle}>Time Clock</Text><Text style={styles.clockError}>Unable to load time clock.</Text><Pressable accessibilityRole="button" onPress={()=>void onRefresh()} style={styles.clockRetry}><Text style={styles.clockRetryText}>Try again</Text></Pressable></View>;
  const shiftSeconds=data!.currentShift?Math.floor((now-new Date(data!.currentShift.startedAt).getTime())/1000):0;
  const breakSeconds=data!.activeBreak?Math.floor((now-new Date(data!.activeBreak.startedAt).getTime())/1000):0;
  const status=data!.activeBreak?"On Break":data!.currentShift?"Clocked In":"Clocked Out";
  return <View style={styles.clockCard} accessibilityLabel={`Time Clock: ${status}`}>
    <View style={styles.clockHeading}><Text style={styles.clockTitle}>Time Clock</Text><View style={[styles.clockBadge,status!=="Clocked Out"&&styles.clockBadgeActive]}><Text style={[styles.clockBadgeText,status!=="Clocked Out"&&styles.clockBadgeTextActive]}>{status}</Text></View></View>
    {data!.currentShift?<Text style={styles.clockDuration}>{durationLabel(shiftSeconds)} <Text style={styles.clockDurationLabel}>this shift</Text></Text>:<Text style={styles.clockMuted}>No shift in progress</Text>}
    {data!.currentShift?<Text style={styles.clockMuted}>Started {timeLabel(data!.currentShift.startedAt,data!.timeZone)}</Text>:null}
    {data!.activeBreak?<Text style={styles.clockBreak}>Break: {durationLabel(breakSeconds)}</Text>:null}
    <View style={styles.clockMetrics}><View><Text style={styles.clockMetricValue}>{durationLabel(data!.todayPayableSeconds)}</Text><Text style={styles.clockMetricLabel}>Today payable</Text></View><View><Text style={styles.clockMetricValue}>{durationLabel(data!.workweek.regularSeconds+data!.workweek.overtimeSeconds)}</Text><Text style={styles.clockMetricLabel}>This workweek</Text></View></View><Pressable accessibilityRole="button" accessibilityLabel="View My Timecards" onPress={()=>router.push({pathname:"/(technician)/timecards/[businessId]",params:{businessId}})}><Text style={styles.clockTimecardsLink}>View My Timecards</Text></Pressable>
    {punch.isError&&punch.variables?.context===context?<Text accessibilityLiveRegion="polite" style={styles.clockError}>{punch.error instanceof Error?punch.error.message:"Your punch was not recorded. Try again."}</Text>:null}
    <View style={styles.clockControls}>{status==="Clocked Out"?<ClockButton label="Clock In" prominent pending={punch.isPending} onPress={()=>submit("clock-in")}/>:status==="On Break"?<ClockButton label="End Break" prominent pending={punch.isPending} onPress={()=>submit("end-break")}/>:<><ClockButton label="Clock Out" pending={punch.isPending} onPress={()=>submit("clock-out")}/><ClockButton label="Start Break" prominent pending={punch.isPending} onPress={chooseBreak}/></>}</View>
  </View>;
}
function ClockButton({label,prominent,pending,onPress}:{label:string;prominent?:boolean;pending:boolean;onPress:()=>void}){
 const styles=useStyles(); const {colors}=useAppTheme();
return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={pending} onPress={onPress} style={[styles.clockControl,prominent&&styles.clockControlPrimary,pending&&styles.clockControlDisabled]}>{pending?<ActivityIndicator color={prominent?"#fff":colors.navy}/>:<Text style={[styles.clockControlText,prominent&&styles.clockControlTextPrimary]}>{label}</Text>}</Pressable>;}
const useStyles=createThemedStyles((colors)=>StyleSheet.create({safe:{flex:1,backgroundColor:colors.background},sectionTitle:{fontSize:20,fontWeight:"800" as const,color:colors.navy,marginTop:4},notice:{fontSize:14,lineHeight:20,color:colors.muted,backgroundColor:colors.softBlue,borderRadius:10,padding:12},tabs:{flexDirection:"row" as const,gap:8},tab:{flex:1,minHeight:42,alignItems:"center" as const,justifyContent:"center" as const,borderWidth:1,borderColor:colors.border,borderRadius:10,backgroundColor:colors.card},selectedTab:{backgroundColor:colors.blue,borderColor:colors.blue},tabText:{fontWeight:"800" as const,color:colors.navy},selectedTabText:{color:colors.onPrimary},group:{gap:10},groupTitle:{fontSize:16,fontWeight:"800" as const,color:colors.muted},clockCard:{backgroundColor:colors.card,borderWidth:1,borderColor:colors.border,borderRadius:16,padding:16,gap:8},clockHeading:{flexDirection:"row" as const,alignItems:"center" as const,justifyContent:"space-between" as const,gap:8},clockTitle:{fontSize:18,fontWeight:"800" as const,color:colors.navy},clockBadge:{paddingHorizontal:9,paddingVertical:4,borderRadius:99,backgroundColor:colors.softBlue},clockBadgeActive:{backgroundColor:colors.successSurface},clockBadgeText:{fontSize:12,fontWeight:"800" as const,color:colors.blue},clockBadgeTextActive:{color:colors.success},clockDuration:{fontSize:27,fontWeight:"800" as const,color:colors.navy},clockDurationLabel:{fontSize:14,fontWeight:"700" as const,color:colors.muted},clockMuted:{fontSize:14,color:colors.muted},clockBreak:{fontSize:14,fontWeight:"700" as const,color:colors.blue},clockMetrics:{flexDirection:"row" as const,gap:24,marginTop:4},clockMetricValue:{fontSize:17,fontWeight:"800" as const,color:colors.navy},clockMetricLabel:{fontSize:12,fontWeight:"600" as const,color:colors.muted,marginTop:2},clockTimecardsLink:{fontWeight:"800" as const,color:colors.blue,paddingVertical:5},clockControls:{flexDirection:"row" as const,gap:8,marginTop:4},clockControl:{flex:1,minHeight:42,alignItems:"center" as const,justifyContent:"center" as const,borderWidth:1,borderColor:colors.border,borderRadius:10,backgroundColor:colors.background},clockControlPrimary:{backgroundColor:colors.blue,borderColor:colors.blue},clockControlDisabled:{opacity:.55},clockControlText:{fontWeight:"800" as const,color:colors.navy},clockControlTextPrimary:{color:colors.onPrimary},clockError:{fontSize:14,color:colors.danger},clockRetry:{alignSelf:"flex-start" as const,paddingVertical:5},clockRetryText:{fontWeight:"800" as const,color:colors.blue}}));
