import {useEffect,useMemo} from "react";
import {ActivityIndicator,Pressable,RefreshControl,ScrollView,StyleSheet,Text,View} from "react-native";
import {useInfiniteQuery} from "@tanstack/react-query";
import {nextRentalAction,type BookingListFilters,type BookingListItem} from "@servonas/shared";
import {mobileBookingList} from "../lib/api";
import {tenantQueryKey} from "../lib/queryState";
import {bookingLocalDate,bookingWindowLabel,bookingListLabel} from "../lib/booking-list-state";
import {addCalendarDays,calendarDateLabel,calendarDays,calendarMonth,monthGrid,monthWindow,shiftCalendarMonth} from "../lib/booking-calendar";
import {DashboardIcon} from "./dashboard-ui";
import {createThemedStyles,useAppTheme} from "./theme-provider";

export function BookingCalendar({businessId,userId,role,filters,timezone,mode,selected,month,onChange,onOpen,onAssign,header}:{
  businessId:string;userId:string;role:string;filters:BookingListFilters;timezone:string;mode:"month"|"day";selected:string;month:string;
  onChange:(date:string,month:string,mode:"month"|"day",timezone?:string)=>void;onOpen:(item:BookingListItem)=>void;onAssign?:(jobId:string,type:"delivery"|"pickup")=>void;header:React.ReactNode;
}){
  const s=useStyles(),{colors:c}=useAppTheme();
  const window=mode==="month"?monthWindow(month):{from:selected,to:selected};
  const request:BookingListFilters={...filters,range:"custom",from:window.from,to:window.to,calendarWindow:true,limit:50,cursor:undefined};
  const result=useInfiniteQuery({queryKey:tenantQueryKey(userId,businessId,"booking-calendar",JSON.stringify([role,request])),
    queryFn:({pageParam,signal})=>mobileBookingList(businessId,{...request,cursor:pageParam},signal),initialPageParam:undefined as string|undefined,
    getNextPageParam:p=>p.nextCursor??undefined,retry:false,staleTime:0,refetchOnMount:"always"});
  const pages=useMemo(()=>result.data?.pages??[],[result.data]),actualZone=pages[0]?.timezone??timezone;
  const {hasNextPage,isFetching,isError,isFetchNextPageError,fetchNextPage}=result;
  useEffect(()=>{if(pages[0]&&actualZone!==timezone)onChange(selected,month,mode,actualZone);},[actualZone,timezone,pages,selected,month,mode,onChange]);
  useEffect(()=>{if(hasNextPage&&!isFetching&&!isError&&!isFetchNextPageError&&pages.length<20)void fetchNextPage();},
    [hasNextPage,isFetching,isError,isFetchNextPageError,fetchNextPage,pages.length]);
  const incomplete=!!result.hasNextPage,waiting=result.isLoading||result.isRefetching||(!result.isFetchedAfterMount&&!!result.data)||result.isFetchingNextPage||incomplete&&pages.length<20&&!result.isError;
  const failed=result.isError||result.isRefetchError||result.isFetchNextPageError;
  const days=useMemo(()=>calendarDays(pages.flatMap(p=>p.items),window.from,window.to,actualZone,filters),[pages,window.from,window.to,actualZone,filters]);
  const today=bookingLocalDate(new Date().toISOString(),actualZone),agenda=days.get(selected);
  const move=(n:number)=>{if(mode==="day"){const d=addCalendarDays(selected,n);onChange(d,calendarMonth(d),mode);}else{
    const m=shiftCalendarMonth(month,n);onChange(m,m,mode);}};
  const changeMode=(m:"month"|"day")=>onChange(selected,calendarMonth(selected),m);
  return <ScrollView stickyHeaderIndices={[0]} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={result.isRefetching&&!result.isFetchingNextPage} onRefresh={()=>void result.refetch()} tintColor={c.blue} colors={[c.blue]}/> }>
    {header}
    <View style={s.card}>
      <View style={s.controls}><View style={[s.segment,{flex:1}]}>{(["month","day"] as const).map(m=><Pressable key={m} accessibilityRole="button" accessibilityState={{selected:mode===m}} onPress={()=>changeMode(m)} style={[s.segmentItem,mode===m&&s.selected]}><Text style={mode===m?s.link:s.muted}>{m==="month"?"Month":"Day"}</Text></Pressable>)}</View>
        <Pressable accessibilityRole="button" onPress={()=>onChange(today,calendarMonth(today),mode)} style={s.todayButton}><Text style={s.link}>Today</Text></Pressable></View>
      <View style={s.row}><Pressable accessibilityRole="button" accessibilityLabel={mode==="month"?"Previous month":"Previous day"} onPress={()=>move(-1)} style={s.nav}><Text style={s.link}>‹</Text></Pressable>
        <Text accessibilityRole="header" style={s.heading}>{calendarDateLabel(mode==="month"?month:selected,mode==="month"?{month:"long",year:"numeric"}:{weekday:"short",month:"short",day:"numeric"})}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={mode==="month"?"Next month":"Next day"} onPress={()=>move(1)} style={s.nav}><Text style={s.link}>›</Text></Pressable>
      </View>
      {mode==="month"?<>
        <View style={s.week}>{["S","M","T","W","T","F","S"].map((d,i)=><Text key={i} style={s.weekday}>{d}</Text>)}</View>
        <View style={s.grid}>{monthGrid(month).map(d=>{
          const data=days.get(d),count=data?.bookings.size??0,inMonth=d.slice(0,7)===month.slice(0,7);
          return <Pressable key={d} accessibilityRole="button" accessibilityLabel={`${calendarDateLabel(d,{month:"long",day:"numeric"})}${d===today?", today":""}${!waiting&&!failed&&!incomplete?`, ${count} bookings`:""}`} accessibilityState={{selected:d===selected}} onPress={()=>onChange(d,calendarMonth(d),mode)} style={[s.cell,d===selected&&s.selectedCell,!inMonth&&{opacity:.45}]}>
            <Text style={[s.date,d===today&&s.todayText,d===selected&&s.link]}>{Number(d.slice(-2))}</Text>
            {!waiting&&!failed&&!incomplete&&count>0?<View style={s.indicators}>{!!data?.deliveries&&<View style={[s.dot,{backgroundColor:c.blue}]}/ >}{!!data?.pickups&&<View style={[s.dot,{backgroundColor:c.purple}]}/ >}<Text style={s.count}>{count}</Text></View>:null}
          </Pressable>;})}</View>
        <Text style={s.muted}><Text style={{color:c.blue}}>●</Text> Delivery   <Text style={{color:c.purple}}>●</Text> Pickup · Numbers show unique bookings</Text>
      </>:null}
    </View>
    <Text accessibilityRole="header" style={s.heading}>{calendarDateLabel(selected,{weekday:"long",month:"short",day:"numeric"})} · Agenda</Text>
    {waiting?<View style={s.notice}><ActivityIndicator color={c.blue}/><Text style={s.muted}>Loading calendar…</Text></View>:failed?<View style={s.notice}><Text accessibilityRole="alert" style={s.text}>Calendar could not be loaded.</Text><Pressable style={s.nav} onPress={()=>void result.refetch()}><Text style={s.link}>Try again</Text></Pressable></View>:
      incomplete?<View style={s.notice}><Text style={s.text}>This period exceeds 1,000 bookings. {mode==="month"?"Choose Day or narrow your filters.":"Narrow your filters."}</Text></View>:
      !agenda?.entries.length?<View style={s.notice}><Text style={s.heading}>No bookings on this day</Text><Text style={s.muted}>Choose another date or change your filters.</Text></View>:
      agenda.entries.map((entry,i)=><Pressable key={`${entry.booking.id}-${entry.operation?.type??"rental"}-${i}`} accessibilityRole="button" accessibilityLabel={`Open booking ${entry.booking.number}, ${entry.operation?.type??"rental"}`} onPress={()=>onOpen(entry.booking)} style={s.card}>
        <View style={s.row}><View style={s.grow}><Text style={s.cardHeading}>{entry.booking.customer??"Customer unavailable"}</Text><Text style={s.muted}>#{entry.booking.number} · {bookingListLabel(entry.booking.status)}</Text></View><DashboardIcon name="chevron" color={c.blue}/></View>
        {entry.booking.endsAt&&bookingLocalDate(entry.booking.startsAt,actualZone)!==bookingLocalDate(new Date(Math.max(Date.parse(entry.booking.startsAt),Date.parse(entry.booking.endsAt)-1)).toISOString(),actualZone)?
          <Text style={s.muted}>Multi-day rental · {bookingWindowLabel(entry.booking.startsAt,entry.booking.endsAt,actualZone)}</Text>:null}
        {entry.operation?<><View style={s.operation}><DashboardIcon name={entry.operation.type} color={entry.operation.type==="delivery"?c.blue:c.purple}/><Text style={[s.link,{color:entry.operation.type==="delivery"?c.blue:c.purple}]}>{bookingListLabel(entry.operation.type)} · {bookingListLabel(entry.operation.status)}</Text></View>
          <Text style={s.muted}>{entry.operation.scheduleConfirmed===false?"Suggested · ":""}{bookingWindowLabel(entry.operation.startsAt,entry.operation.endsAt,actualZone)}</Text>
          <Text style={[s.muted,!entry.operation.employees.length&&!["completed","canceled"].includes(entry.operation.status)&&{color:c.warning}]}>{entry.operation.employees.join(", ")||(["completed","canceled"].includes(entry.operation.status)?"No active assignment":"Unassigned")}</Text></>:<Text style={s.muted}>Rental period · {entry.booking.product??"Equipment unavailable"}</Text>}
        {onAssign&&entry.booking.jobId&&entry.operation&&!(["completed","canceled"] as string[]).includes(entry.operation.status)?<Pressable accessibilityRole="button" style={s.todayButton} onPress={e=>{e.stopPropagation();onAssign(entry.booking.jobId!,entry.operation!.type);}}><Text style={s.link}>{entry.operation.employees.length?"Change":"Assign"} technician</Text></Pressable>:null}
        {nextRentalAction(entry.booking.status,entry.booking.operations)?.label?<Pressable accessibilityRole="button" style={s.todayButton} onPress={e=>{e.stopPropagation();const action=nextRentalAction(entry.booking.status,entry.booking.operations)!;if(onAssign&&entry.booking.jobId&&action.label.startsWith("Review"))onAssign(entry.booking.jobId,action.type);else onOpen(entry.booking);}}><Text style={s.link}>Next · {nextRentalAction(entry.booking.status,entry.booking.operations)!.label}</Text></Pressable>:null}
      </Pressable>)}
  </ScrollView>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
  content:{padding:16,gap:6,paddingBottom:28},card:{backgroundColor:c.card,borderWidth:1,borderColor:c.border,borderRadius:20,padding:14,gap:6},
  controls:{flexDirection:"row",alignItems:"center",gap:6},
  row:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:6},grow:{flex:1,minWidth:0},
  heading:{fontSize:18,fontWeight:"700",color:c.navy,flexShrink:1,textAlign:"center"},text:{fontSize:15,color:c.navy},muted:{fontSize:13,color:c.muted},link:{fontSize:15,fontWeight:"700",color:c.blue},
  cardHeading:{fontSize:18,fontWeight:"700",color:c.navy},
  segment:{flexDirection:"row",backgroundColor:c.background,borderRadius:12,padding:3},segmentItem:{flex:1,minHeight:44,alignItems:"center",justifyContent:"center"},selected:{backgroundColor:c.softBlue,borderRadius:10},
  nav:{minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center"},todayButton:{minHeight:44,alignSelf:"center",justifyContent:"center",paddingHorizontal:8},
  week:{flexDirection:"row"},weekday:{width:"14.2857%",textAlign:"center",color:c.muted,fontSize:12,fontWeight:"600"},
  grid:{flexDirection:"row",flexWrap:"wrap"},cell:{width:"14.2857%",minHeight:44,alignItems:"center",justifyContent:"center",borderRadius:10},selectedCell:{backgroundColor:c.softBlue,borderColor:c.blue,borderWidth:1},
  date:{fontSize:15,color:c.navy},todayText:{fontWeight:"800",color:c.blue,textDecorationLine:"underline"},indicators:{flexDirection:"row",alignItems:"center",gap:2},dot:{width:5,height:5,borderRadius:3},count:{fontSize:10,color:c.muted},
  operation:{flexDirection:"row",alignItems:"center",gap:8,flexWrap:"wrap"},notice:{padding:18,gap:8,alignItems:"center"}
}));
