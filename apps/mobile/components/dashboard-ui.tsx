import {Pressable,StyleSheet,Text,View,Switch,Linking,Alert,useWindowDimensions} from "react-native";
import {createThemedStyles,useAppTheme} from "./theme-provider";
import type {AssignedJobSummary,OwnerManagerDashboardData,TechnicianHomeData,MobileUpcomingBookings,MobileFinancialDashboard} from "@servonas/shared";
import {dashboardMoney,dashboardSingleColumn,metricValueSize} from "../lib/dashboard-presentation";
import {timeLabel,statusLabel,bookingStatusLabel} from "../lib/presentation";
import {eligibleWidgets,widgetLabels,moveWidget,nextAssignedJob,type Layout,type Widget} from "../lib/dashboard-layout";

export type IconName="home"|"bookings"|"messages"|"team"|"more"|"my-day"|"jobs"|"timecards"|"chevron"|"plus"|"edit"|"alert"|"calendar"|"wallet"|"clock"|"pin"|"up"|"down"|"receipt"|"check"|"delivery"|"pickup";
type Segment=[number,number,number,number];
const lines:Record<IconName,Segment[]>={
 home:[[3,11,12,3],[12,3,21,11],[5,10,5,21],[5,21,19,21],[19,21,19,10],[10,21,10,15],[10,15,14,15],[14,15,14,21]],
 "my-day":[[3,11,12,3],[12,3,21,11],[5,10,5,21],[5,21,19,21],[19,21,19,10],[10,21,10,15],[10,15,14,15],[14,15,14,21]],
 bookings:[[4,6,20,6],[20,6,20,21],[20,21,4,21],[4,21,4,6],[4,10,20,10],[8,3,8,8],[16,3,16,8]],
 calendar:[[4,6,20,6],[20,6,20,21],[20,21,4,21],[4,21,4,6],[4,10,20,10],[8,3,8,8],[16,3,16,8]],
 messages:[[4,4,20,4],[20,4,20,16],[20,16,10,16],[10,16,5,20],[5,20,5,16],[5,16,4,16],[4,16,4,4]],
 team:[[8,12,5,15],[5,15,4,20],[4,20,20,20],[20,20,19,15],[19,15,16,12],[9,8,9,5],[9,5,12,3],[12,3,15,5],[15,5,15,8],[15,8,12,11],[12,11,9,8]],
 more:[[4,12,6,12],[11,12,13,12],[18,12,20,12]],
 jobs:[[5,5,19,5],[19,5,19,21],[19,21,5,21],[5,21,5,5],[8,10,16,10],[8,14,16,14],[8,17,13,17]],
 timecards:[[12,3,18,5],[18,5,21,11],[21,11,19,17],[19,17,13,21],[13,21,6,19],[6,19,3,13],[3,13,5,7],[5,7,12,3],[12,7,12,12],[12,12,16,14]],
 clock:[[12,3,18,5],[18,5,21,11],[21,11,19,17],[19,17,13,21],[13,21,6,19],[6,19,3,13],[3,13,5,7],[5,7,12,3],[12,7,12,12],[12,12,16,14]],
 chevron:[[9,6,15,12],[15,12,9,18]],plus:[[12,5,12,19],[5,12,19,12]],
 edit:[[4,20,5,15],[5,15,16,4],[16,4,20,8],[20,8,9,19],[9,19,4,20]],
 alert:[[12,3,22,20],[22,20,2,20],[2,20,12,3],[12,9,12,14],[12,17,12,18]],
 wallet:[[4,6,19,6],[19,6,19,9],[19,9,21,9],[21,9,21,17],[21,17,19,17],[19,17,19,20],[19,20,4,20],[4,20,4,6],[16,13,19,13]],
 pin:[[12,21,5,11],[5,11,6,6],[6,6,12,3],[12,3,18,6],[18,6,19,11],[19,11,12,21],[10,10,14,10]],
 receipt:[[5,3,19,3],[5,3,5,21],[19,3,19,21],[5,21,9,18],[9,18,13,21],[13,21,19,18],[8,8,16,8],[8,12,16,12]],
 check:[[3,12,8,20],[8,20,21,5]],
 up:[[5,15,12,8],[12,8,19,15]],down:[[5,9,12,16],[12,16,19,9]]
 ,delivery:[[2,6,14,6],[14,6,14,17],[2,6,2,17],[2,17,6,17],[10,17,17,17],[14,10,18,10],[18,10,22,14],[22,14,22,17],[21,17,22,17],[6,17,8,15],[8,15,10,17],[10,17,8,19],[8,19,6,17],[17,17,19,15],[19,15,21,17],[21,17,19,19],[19,19,17,17]],
 pickup:[[4,12,4,20],[4,20,20,20],[20,20,20,12],[4,12,9,12],[15,12,20,12],[12,3,12,15],[7,8,12,3],[12,3,17,8],[7,15,12,15],[12,15,17,15]]
};
export function DashboardIcon({name,color,size=24}:{name:IconName;color:string;size?:number}){
 const scale=size/24;
 return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{width:size,height:size,position:"relative"}}>
 {lines[name].map(([x,y,x2,y2],i)=>{
  const dx=(x2-x)*scale,dy=(y2-y)*scale,length=Math.hypot(dx,dy);
  return <View key={i} style={{position:"absolute",left:(x+x2)*scale/2-length/2,top:(y+y2)*scale/2-1,width:length,height:2,borderRadius:2,backgroundColor:color,transform:[{rotate:`${Math.atan2(dy,dx)}rad`}]}}/>;
 })}</View>;
}
export function DashboardHeader({workspace,subtitle,detail,onWorkspace}:{workspace:string;subtitle:string;detail?:string;onWorkspace:()=>void}){
 const s=useStyles(),{colors:c}=useAppTheme();
 return <View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel={`Switch workspace or experience, current workspace ${workspace}`} onPress={onWorkspace} style={s.workspaceButton}>
 <View style={s.workspaceIcon}><DashboardIcon name="home" color={c.blue} size={21}/></View><Text numberOfLines={1} style={s.selectorText}>{workspace}</Text><DashboardIcon name="down" color={c.navy} size={16}/></Pressable>
 <Text accessibilityRole="header" style={s.headerTitle}>{subtitle}</Text>{detail?<Text style={s.muted}>{detail}</Text>:null}</View>;
}
export function DashboardButton({label,onPress,primary=false,icon,disabled=false}:{label:string;onPress:()=>void;primary?:boolean;icon?:IconName;disabled?:boolean}){
 const s=useStyles(),{colors:c}=useAppTheme();
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button,primary&&s.primary,disabled&&{opacity:0.6}]}>{icon?<DashboardIcon name={icon} color={primary?c.onPrimarySurface:c.blue} size={19}/>:null}<Text style={[s.buttonText,primary&&s.primaryText]}>{label}</Text></Pressable>;
}
function Section({title,children}:{title:string;children:React.ReactNode}){
 const s=useStyles();return <View style={s.section}><Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>{children}</View>;
}
export function DashboardNotice({title,detail,onRetry,compact=false}:{title:string;detail:string;onRetry?:()=>void;compact?:boolean}){
 const s=useStyles();return <View style={[s.card,compact&&s.compactNotice]}><Text style={s.cardTitle}>{title}</Text><Text style={s.muted}>{detail}</Text>{onRetry?<DashboardButton label="Try again" onPress={onRetry}/>:null}</View>;
}
type Job=Omit<AssignedJobSummary,"assignmentRole">;
function WorkRow({job,timezone,onJob}:{job:Job;timezone:string;onJob:(id:string)=>void}){
 const s=useStyles(),{colors:c}=useAppTheme();
 return <Pressable accessibilityRole="button" accessibilityLabel={`Open job ${job.jobNumber}: ${job.title}`} onPress={()=>onJob(job.id)} style={s.workRow}>
 <View style={s.grow}><Text style={s.small}>{timeLabel(job.startsAt,timezone)} · #{job.jobNumber}</Text><Text style={s.cardTitle}>{job.title}</Text><Text style={s.muted}>{[job.customerDisplayName,job.serviceAddress].filter(Boolean).join(" · ")||"Location not provided"}</Text></View><DashboardIcon name="chevron" color={c.muted} size={18}/></Pressable>;
}
export type OwnerDashboardProps={
 data:OwnerManagerDashboardData; upcoming:MobileUpcomingBookings["items"]; upcomingLoading:boolean; upcomingError:boolean; truncated:boolean;
 onAssign?:(id:string)=>void; layout:Layout; onWorkspace:()=>void; onCreate:()=>void; onEdit:()=>void; onJob:(id:string)=>void;
 displayName?:string|null; financial?:MobileFinancialDashboard|null; techniciansClockedIn?:number|null; showTechniciansClockedIn?:boolean; onSchedule:(filter:"today"|"pending"|"unassigned")=>void; onRetry:()=>void; canCreate:boolean;
};
export function businessDate(date:string){
 try{return new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"));}
 catch{return date;}
}
export function dashboardGreeting(name:string|null|undefined,timezone:string,now=new Date()){
 if(!name?.trim())return "Owner dashboard";
 let hour=12;
 try{hour=Number(new Intl.DateTimeFormat("en-US",{hour:"numeric",hourCycle:"h23",timeZone:timezone}).format(now));}catch{/* Use neutral midday greeting. */}
 return `Good ${hour<12?"morning":hour<18?"afternoon":"evening"}, ${name.trim().split(/\s+/)[0]}`;
}
export function OwnerDashboard({onAssign,data,upcoming,upcomingLoading,upcomingError,truncated,layout,onWorkspace,onCreate,onEdit,onJob,onSchedule,onRetry,canCreate,displayName,financial,techniciansClockedIn,showTechniciansClockedIn=false}:OwnerDashboardProps){
 const s=useStyles(),{colors:c}=useAppTheme(),{width,fontScale}=useWindowDimensions(),o=data.operational,eligible=eligibleWidgets(data.workspace);
 const visible=layout.filter(e=>e.visible&&eligible.includes(e.id)).map(e=>e.id);
 const greeting=dashboardGreeting(displayName,o.timezone);
 const metric=(value:number|string,label:string)=> <View style={[s.metric,dashboardSingleColumn(width,fontScale)&&s.metricWide]}><Text style={s.heroValue}>{value}</Text><Text style={s.heroLabel}>{label}</Text></View>;
 const widget=(id:Widget)=>{
  if(id==="operations")return <View style={[s.hero,s.compactHero]}><Text style={s.heroEyebrow}>DAILY OVERVIEW</Text><Text style={s.heroTitle}>Today’s operations</Text>
   <View style={[s.metrics,dashboardSingleColumn(width,fontScale)&&s.metricsWrap]}>{metric(o.jobsToday,"Jobs today")}{metric(o.inProgressJobs,"In progress")}{showTechniciansClockedIn?metric(techniciansClockedIn??"—","Techs clocked in"):null}</View>
   <DashboardButton label="View today’s schedule" onPress={()=>onSchedule("today")}/></View>;
  if(id==="attention")return <Section title="Needs attention"><View style={s.card}>
   <Pressable accessibilityRole="button" onPress={()=>onSchedule("unassigned")} style={s.lineRow}><DashboardIcon name="alert" color={o.unassignedJobs>0?c.warning:c.muted}/><View style={s.grow}><Text style={s.cardTitle}>Unassigned jobs</Text><Text style={s.muted}>Today’s active work</Text></View><Text style={[s.count,{color:o.unassignedJobs>0?c.warning:c.muted}]}>{o.unassignedJobs}</Text></Pressable>
   <View style={s.divider}/><Pressable accessibilityRole="button" onPress={()=>onSchedule("pending")} style={s.lineRow}><DashboardIcon name="calendar" color={o.pendingBookings>0?c.warning:c.muted}/><View style={s.grow}><Text style={s.cardTitle}>Pending bookings</Text><Text style={s.muted}>Website bookings today</Text></View><Text style={[s.count,{color:o.pendingBookings>0?c.warning:c.muted}]}>{o.pendingBookings}</Text></Pressable>
  </View></Section>;
  if(id==="upcoming")return <Section title="Upcoming bookings"><View style={s.card}>
   {upcomingLoading?<Text style={s.muted}>Loading upcoming bookings…</Text>:upcomingError?<DashboardNotice title="Upcoming bookings unavailable" detail="Check your connection and try again." onRetry={onRetry}/>:upcoming.length?upcoming.slice(0,4).map(b=><View key={b.id} style={s.workRow}><View style={s.grow}><Text style={s.small}>{timeLabel(b.startsAt,o.timezone)} · Booking #{b.number}</Text><Text style={s.cardTitle}>{b.customer??"Customer not provided"}</Text><Text style={s.muted}>{bookingStatusLabel(b.status)}</Text></View>{b.jobId&&onAssign?<DashboardButton label="Assign technician" onPress={()=>onAssign(b.jobId!)}/>:null}{b.jobId?<DashboardButton label="View job" onPress={()=>onJob(b.jobId!)}/>:null}</View>):<Text style={s.muted}>No upcoming bookings found.</Text>}
   {truncated?<Text style={s.small}>Schedule limited to the first 100 jobs.</Text>:null}
  </View></Section>;
  if(id==="workforce")return <Section title="Workforce"><View style={s.card}><Text style={s.cardTitle}>{o.techniciansWorking} technicians on assignment</Text><Text style={s.muted}>Assigned, en route or on site.</Text></View></Section>;
  if(id==="financial"){
   return <Section title="Financial overview"><FinancialMetricCards financial={financial}/></Section>;
  }
 };
 return <><DashboardHeader workspace={data.workspace.displayName} subtitle={greeting} detail={businessDate(o.asOfDate)} onWorkspace={onWorkspace}/>
 <View style={s.actionRow}>{canCreate?<DashboardButton label="New booking" primary icon="plus" onPress={onCreate}/>:null}<DashboardButton label="Edit dashboard" icon="edit" onPress={onEdit}/></View>
 {visible.length?visible.map(id=><View key={id}>{widget(id)}</View>):<DashboardNotice title="No widgets visible" detail="Edit your dashboard to show a widget." onRetry={onEdit}/>}</>;
}
export function FinancialMetricCards({financial}:{financial?:MobileFinancialDashboard|null}){
 const s=useStyles(),{colors:c}=useAppTheme(),{width,fontScale}=useWindowDimensions();
 const single=dashboardSingleColumn(width,fontScale);
 const money=(value:number|null|undefined)=>dashboardMoney(value,financial?.currency);
 const cards=[
  {label:"Collected today",value:money(financial?.collectedTodayCents),icon:"receipt" as const,fg:c.success,bg:c.successSurface},
  {label:"Booked this month",value:money(financial?.bookedMonthCents),icon:"calendar" as const,fg:c.blue,bg:c.softBlue},
  {label:"Outstanding",value:money(financial?.outstandingCents),icon:"wallet" as const,fg:c.warning,bg:c.warningSurface},
  {label:"Confirmed bookings",value:financial?.confirmedMonthCount==null?"Unavailable":String(financial.confirmedMonthCount),icon:"check" as const,fg:c.purple,bg:c.purpleSurface}
 ];
 const featured=money(financial?.collectedMonthCents);
 return <View style={s.financialGrid}>
  <View accessible accessibilityLabel={`Collected this month: ${featured}`} style={s.featuredMetric}>
   <DashboardIcon name="wallet" color={c.onPrimarySurface} size={23}/>
   <Text style={s.featuredLabel}>Collected this month</Text>
   <Text style={[s.featuredValue,{fontSize:metricValueSize(featured,width-72,fontScale,32)}]}>{featured}</Text>
  </View>
  <View style={s.financialGridRow}>{cards.map(card=>
   <View key={card.label} accessible accessibilityLabel={`${card.label}: ${card.value}`}
    style={[s.metricCard,single&&s.metricCardFull,{backgroundColor:card.bg}]}>
    <DashboardIcon name={card.icon} color={card.fg} size={21}/>
    <Text style={[s.metricCardLabel,{color:card.fg}]}>{card.label}</Text>
    <Text style={[s.metricCardValue,{fontSize:metricValueSize(card.value,single?width-68:(width-76)/2,fontScale,23)}]}>{card.value}</Text>
   </View>)}</View>
 </View>;
}
export function DashboardEditor({layout,onChange,onSave,onCancel,onDefault,saving,error,conflict=false,dirty=true}:{layout:Layout;onChange:(l:Layout)=>void;onSave:()=>void;onCancel:()=>void;onDefault:()=>void;saving:boolean;error:string|null;conflict?:boolean;dirty?:boolean}){
 const s=useStyles(),{colors:c}=useAppTheme();
 return <Section title="Edit dashboard"><Text style={s.muted}>Choose and arrange widgets for this workspace.</Text><Text accessibilityLiveRegion="polite" style={s.small}>{dirty?"Unsaved changes":"No unsaved changes"}</Text><View style={s.card}>
 {layout.map((entry,i)=><View key={entry.id} style={s.editorRow}><View style={s.grow}><Text style={s.cardTitle}>{widgetLabels[entry.id]}</Text></View>
 <Pressable accessibilityRole="button" accessibilityLabel={`Move ${widgetLabels[entry.id]} up`} disabled={saving||i===0} onPress={()=>onChange(moveWidget(layout,entry.id,-1))} style={s.iconButton}><DashboardIcon name="up" color={i===0?c.border:c.blue} size={20}/></Pressable>
 <Pressable accessibilityRole="button" accessibilityLabel={`Move ${widgetLabels[entry.id]} down`} disabled={saving||i===layout.length-1} onPress={()=>onChange(moveWidget(layout,entry.id,1))} style={s.iconButton}><DashboardIcon name="down" color={i===layout.length-1?c.border:c.blue} size={20}/></Pressable>
 <Switch disabled={saving} accessibilityLabel={`Show ${widgetLabels[entry.id]}`} value={entry.visible} onValueChange={v=>onChange(layout.map(e=>e.id===entry.id?{...e,visible:v}:e))}/>
 </View>)}</View>
 {error?<Text style={s.error}>{error}</Text>:null}<DashboardButton label="Restore defaults" disabled={saving} onPress={onDefault}/>
 <View style={s.fullWidth}><DashboardButton label={saving?"Saving…":"Save Dashboard"} disabled={saving||conflict||!dirty} primary onPress={onSave}/></View>
 <DashboardButton label="Cancel" disabled={saving} onPress={onCancel}/></Section>;
}
export function TechnicianDashboard({data,onWorkspace,onJob,clock,operationTypes,equipmentSummaries}:{data:TechnicianHomeData;operationTypes?:("delivery"|"pickup")[];equipmentSummaries?:string[];onWorkspace:()=>void;onJob:(id:string)=>void;clock:React.ReactNode}){
 const s=useStyles(),next=nextAssignedJob(data.currentJob,data.todayJobs,data.upcomingJobs),tz=(data as TechnicianHomeData & {timezone?:string}).timezone;
 return <><DashboardHeader workspace={data.workspace.displayName} subtitle="My day" detail={`Hello, ${data.technician.displayName.split(" ")[0]}`} onWorkspace={onWorkspace}/>
 <Section title={data.currentJob?"Current job":"Next assigned job"}>{next?<View style={s.hero}>
 <Text style={s.heroEyebrow}>{operationTypes?.length?operationTypes.map(t=>t.toUpperCase()).join(" / "):`JOB #${next.jobNumber}`} · {statusLabel(next.status).toUpperCase()}</Text>
 <Text style={s.heroTitle}>{next.title}</Text><Text style={s.heroLabel}>{timeLabel(next.startsAt,tz)}</Text>
 {next.customerDisplayName?<Text style={s.heroLabel}>{next.customerDisplayName}</Text>:null}
 {next.serviceAddress?<View style={s.lineRow}><DashboardIcon name="pin" color="#FFFFFF" size={19}/><Text style={s.heroLabel}>{next.serviceAddress}</Text></View>:null}
 {equipmentSummaries?.length?<Text style={s.heroLabel}>Equipment · {equipmentSummaries.join(" · ")}</Text>:null}
 <View style={s.lineRow}>{next.serviceAddress?<DashboardButton label="Directions" icon="pin" onPress={()=>{void Linking.openURL("https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(next.serviceAddress!)).catch(()=>Alert.alert("Directions unavailable","Unable to open maps."));}}/>:null}
 <DashboardButton label="View Job" onPress={()=>onJob(next.id)}/></View></View>:
 <DashboardNotice compact title="No assigned jobs" detail="Your next assignment will appear here."/>}</Section>
 {clock}
 <Section title="Today’s schedule">{data.todayJobs.length?<View style={s.card}>{data.todayJobs.map(job=><WorkRow key={job.id} job={job} timezone={tz??"UTC"} onJob={onJob}/>)}</View>:<DashboardNotice compact title="No jobs today" detail="There are no assigned jobs scheduled for today."/>}</Section>
 </>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
 header:{alignItems:"flex-start",gap:4,paddingTop:0},workspaceButton:{flexDirection:"row",alignItems:"center",gap:8,minHeight:48,maxWidth:"100%"},workspaceIcon:{width:36,height:36,borderRadius:12,backgroundColor:c.softBlue,alignItems:"center",justifyContent:"center"},grow:{flex:1,minWidth:0},eyebrow:{fontSize:11,fontWeight:"800",letterSpacing:2,color:c.blue},headerTitle:{fontSize:28,fontWeight:"800",color:c.navy,marginTop:2},
 selector:{flexDirection:"row",alignItems:"center",gap:4,maxWidth:"48%",minHeight:48,paddingHorizontal:10,borderWidth:1,borderColor:c.border,borderRadius:13,backgroundColor:c.card},selectorText:{color:c.navy,fontWeight:"700",fontSize:13,flexShrink:1},
 intro:{gap:10,alignItems:"flex-start"},small:{color:c.muted,fontSize:12,fontWeight:"600"},pageTitle:{fontSize:23,fontWeight:"800",color:c.navy},sectionHeading:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8},
 clockDuration:{fontSize:20,fontWeight:"800",color:c.navy},clockBadge:{flexDirection:"row",alignItems:"center",gap:6,paddingHorizontal:10,paddingVertical:5,borderRadius:16},clockBadgeText:{fontSize:13,fontWeight:"800"},clockDot:{width:8,height:8,borderRadius:4},section:{gap:10},sectionTitle:{fontSize:20,fontWeight:"800",color:c.navy},card:{backgroundColor:c.card,borderColor:c.border,borderWidth:1,borderRadius:20,padding:14,gap:8},
 financialGrid:{gap:10},financialGridRow:{flexDirection:"row",flexWrap:"wrap",gap:10},
 featuredMetric:{backgroundColor:c.primarySurface,borderRadius:20,padding:16,gap:4},
 featuredLabel:{fontSize:15,fontWeight:"700",color:c.onPrimarySurface},
 featuredValue:{fontSize:32,fontWeight:"800",color:c.onPrimarySurface,flexShrink:1},
 metricCard:{flexGrow:1,flexBasis:"46%",minWidth:0,borderRadius:18,padding:14,gap:5},
 metricCardFull:{flexBasis:"100%"},
 metricCardLabel:{fontSize:14,fontWeight:"700"},metricCardValue:{fontSize:23,fontWeight:"800",color:c.navy,flexShrink:1},
 financialValue:{fontSize:19,fontWeight:"800",color:c.navy,flexShrink:1,textAlign:"right"},
 cardTitle:{fontSize:16,fontWeight:"800",color:c.navy},muted:{fontSize:14,lineHeight:20,color:c.muted},
 button:{minHeight:48,borderWidth:1,borderColor:c.border,backgroundColor:c.card,borderRadius:13,paddingHorizontal:12,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:6},buttonText:{fontSize:14,fontWeight:"800",color:c.blue},primary:{backgroundColor:c.primarySurface,borderColor:c.primarySurface},primaryText:{color:c.onPrimarySurface},
 compactNotice:{padding:10,gap:3},compactHero:{padding:14,gap:8},
 hero:{backgroundColor:c.primarySurface,borderRadius:22,padding:18,gap:12},heroEyebrow:{fontSize:11,fontWeight:"800",letterSpacing:1.3,color:c.onPrimarySurface},heroTitle:{fontSize:23,fontWeight:"800",color:c.onPrimarySurface},heroLabel:{fontSize:13,lineHeight:19,color:c.onPrimarySurface},
 metrics:{flexDirection:"row",gap:0},metricsWrap:{flexWrap:"wrap",gap:8},metricWide:{flexBasis:"45%"},actionRow:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:8},metric:{flex:1,gap:3,borderLeftWidth:1,borderColor:"rgba(255,255,255,0.35)",paddingLeft:10},fullWidth:{alignSelf:"stretch"},heroValue:{fontSize:28,fontWeight:"800",color:c.onPrimarySurface},
 lineRow:{flexDirection:"row",alignItems:"center",gap:10},count:{fontSize:21,fontWeight:"800",color:c.blue},divider:{height:1,backgroundColor:c.border},
 workRow:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8},editorRow:{flexDirection:"row",alignItems:"center",gap:4,minHeight:52},iconButton:{width:44,minHeight:48,alignItems:"center",justifyContent:"center"},error:{color:c.danger,fontSize:14}
}));

export function DashboardClockPanel({status,children}:{status:string;children:React.ReactNode}){
 const s=useStyles(),{colors:c}=useAppTheme();
 const tone=status==="On Break"?{color:c.warning,backgroundColor:c.warningSurface}:status==="Clocked In"?{color:c.success,backgroundColor:c.successSurface}:{color:c.muted,backgroundColor:c.background};
 return <View style={s.section}><Text accessibilityRole="header" style={s.sectionTitle}>Time clock</Text><View style={s.card} accessibilityLabel={`Time clock: ${status}`}><View style={s.sectionHeading}><View style={[s.clockBadge,{backgroundColor:tone.backgroundColor}]}><View style={[s.clockDot,{backgroundColor:tone.color}]}/><Text style={[s.clockBadgeText,{color:tone.color}]}>{status}</Text></View></View>{children}</View></View>;
}

export function DashboardClockReadout({duration,started,breakDuration,today,week,children}:{duration?:string;started?:string;breakDuration?:string;today:string;week:string;children:React.ReactNode}){
 const s=useStyles();
 return <>{children}<Text style={s.clockDuration}>{duration?`${duration} this shift`:"No shift in progress"}</Text>
 {started?<Text style={s.muted}>Started {started}</Text>:null}
 {breakDuration?<Text style={s.muted}>Break: {breakDuration}</Text>:null}
 <View style={s.lineRow}><View style={s.grow}><Text style={s.cardTitle}>{today}</Text><Text style={s.small}>Today payable</Text></View>
 <View style={s.grow}><Text style={s.cardTitle}>{week}</Text><Text style={s.small}>This workweek</Text></View></View></>;
}
