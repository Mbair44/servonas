import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {ActivityIndicator,FlatList,Keyboard,Modal,Pressable,RefreshControl,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {useLocalSearchParams,useRouter} from "expo-router";
import {useInfiniteQuery,useQuery} from "@tanstack/react-query";
import {bookingListStatuses,bookingPaymentStatuses,operationStatuses,isoDateSchema,type BookingListFilters,type BookingListItem} from "@servonas/shared";
import {useNavigation} from "../../../../components/navigation-provider";
import {createThemedStyles,useAppTheme} from "../../../../components/theme-provider";
import {DashboardIcon} from "../../../../components/dashboard-ui";
import {TechnicianAssignmentSheet,type AssignmentEntry} from "../../../../components/technician-assignment-sheet";
import {BookingListCard} from "../../../../components/booking-list-card";
import {BookingCalendar} from "../../../../components/booking-calendar";
import {calendarMonth} from "../../../../lib/booking-calendar";
import {mobileAssignableEmployees,mobileBookingList} from "../../../../lib/api";
import {tenantQueryKey} from "../../../../lib/queryState";
import {activeBookingFilters,bookingDateLabel,bookingListLabel,bookingLocalDate,bookingViewKey,defaultBookingFilters,getBookingView,saveBookingView} from "../../../../lib/booking-list-state";
import {bookingStatusLabel} from "../../../../lib/presentation";

export default function Bookings(){
  const {businessId}=useLocalSearchParams<{businessId:string}>(),{state,workspace}=useNavigation(),s=useStyles();
  if(state.phase!=="ready"||!state.userId||workspace?.id!==businessId||!workspace.availableCapabilities.includes("operational_dashboard"))
    return <SafeAreaView style={s.safe}><Text style={s.text}>Booking access is unavailable.</Text></SafeAreaView>;
  return <BookingWorkspace key={bookingViewKey(state.userId,businessId,workspace.membershipRole)} businessId={businessId} userId={state.userId}
    role={workspace.membershipRole} name={workspace.displayName} financial={["owner","admin","manager"].includes(workspace.membershipRole)&&workspace.availableCapabilities.includes("financial_dashboard")}/>;
}
type Row={kind:"heading";key:string;date:string}|{kind:"booking";key:string;item:BookingListItem};
function BookingWorkspace({businessId,userId,role,name,financial}:{businessId:string;userId:string;role:string;name:string;financial:boolean}){
  const s=useStyles(),{colors:c}=useAppTheme(),router=useRouter(),key=bookingViewKey(userId,businessId,role);
  const initial=useRef(getBookingView(key)).current;
  const saved=useRef(initial);
  const [view,setView]=useState(initial.view??"list"),[mode,setMode]=useState(initial.calendarMode??"month");
  const [calendar,setCalendar]=useState(()=>({selected:initial.selectedDate??"",month:initial.month??"",timezone:initial.timezone??""}));
  const [filters,setFilters]=useState(initial.filters),[query,setQuery]=useState(initial.query),[sheet,setSheet]=useState(false);
  const [assignment,setAssignment]=useState<AssignmentEntry|null>(null);
  const assign=(jobId:string,target:AssignmentEntry["target"])=>setAssignment({jobId,target});
  const list=useRef<FlatList<Row>>(null),offset=useRef(initial.offset),restore=useRef(initial.offset>0);
  const save=(f:BookingListFilters,q:string,reset=true)=>{
    if(reset){offset.current=0;restore.current=false;list.current?.scrollToOffset({offset:0,animated:false});}
    saved.current={...saved.current,filters:f,query:q,offset:offset.current};saveBookingView(key,saved.current);
  };
  useEffect(()=>{
    const timer=setTimeout(()=>{
      const q=query.trim();
      if(q!==filters.q){const next={...filters,q,cursor:undefined};setFilters(next);save(next,query);}
    },300);
    return()=>clearTimeout(timer);
    // Search is committed after typing stops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[query,filters]);
  const result=useInfiniteQuery({
    queryKey:tenantQueryKey(userId,businessId,"booking-list",JSON.stringify([role,filters])),
    queryFn:({pageParam,signal})=>mobileBookingList(businessId,{...filters,cursor:pageParam},signal),
    initialPageParam:undefined as string|undefined,getNextPageParam:page=>page.nextCursor??undefined,
    enabled:view==="list",retry:false,staleTime:0,refetchOnMount:"always",
  });
  const timezone=result.data?.pages[0]?.timezone??"UTC";
  const changeCalendar=useCallback((selected:string,month:string,calendarMode:"month"|"day",zone?:string)=>{
    const tz=zone??saved.current.timezone??timezone;
    if(zone&&zone!==calendar.timezone){selected=bookingLocalDate(new Date().toISOString(),zone);month=calendarMonth(selected);}
    const next={selected,month,timezone:tz};setCalendar(next);setMode(calendarMode);
    saved.current={...saved.current,selectedDate:selected,month,timezone:tz,calendarMode};saveBookingView(key,saved.current);
  },[key,timezone,calendar.timezone]);
  const switchView=(next:"list"|"calendar")=>{
    Keyboard.dismiss();setView(next);
    let nextCalendar=calendar;
    if(next==="calendar"&&(!calendar.selected||calendar.timezone!==timezone)){
      const selected=bookingLocalDate(new Date().toISOString(),timezone);
      nextCalendar={selected,month:calendarMonth(selected),timezone};setCalendar(nextCalendar);
    }
    if(next==="list")restore.current=offset.current>0;
    saved.current={...saved.current,view:next,selectedDate:nextCalendar.selected,month:nextCalendar.month,timezone:nextCalendar.timezone,calendarMode:mode};
    saveBookingView(key,saved.current);
  };
  const denied=[401,403].includes((result.error as {status?:number}|null)?.status??0);
  const validating=!!result.data&&!result.isFetchedAfterMount;
  const unavailable=denied||result.isRefetchError;
  const rows=useMemo(()=>{
    const out:Row[]=[],seen=new Set<string>();let previous="";
    for(const page of result.data?.pages??[])for(const item of page.items){
      if(seen.has(item.id))continue;seen.add(item.id);
      const date=bookingLocalDate(item.startsAt,timezone);
      if(!filters.custodyOnly&&date!==previous){out.push({kind:"heading",key:"day-"+date,date:bookingDateLabel(item.startsAt,timezone)});previous=date;}
      out.push({kind:"booking",key:item.id,item});
    }
    return out;
  },[result.data,timezone,filters.custodyOnly]);
  const clear=()=>{const next={...defaultBookingFilters(),q:query.trim()};setFilters(next);save(next,query);setSheet(false);};
  const openCustody=()=>{
    const next:BookingListFilters={range:"all",q:"",limit:25,includeTest:true,includeInactive:true,custodyOnly:true};
    setQuery("");setFilters(next);save(next,"");
  };
  const apply=(next:BookingListFilters)=>{next={...next,q:query.trim(),cursor:undefined};setFilters(next);save(next,query);setSheet(false);};
  const open=(item:BookingListItem)=>{
    Keyboard.dismiss();
    if(item.jobId)router.push({pathname:"/(protected)/jobs/[businessId]/[jobId]",params:{businessId,jobId:item.jobId}} as never);
    else router.push({pathname:"/(office)/bookings/[businessId]/[bookingId]",params:{businessId,bookingId:item.id}} as never);
  };
  const count=activeBookingFilters(view==="calendar"?{...filters,range:"upcoming"}:filters);
  const header=<View style={s.header}>
    <Text accessibilityRole="header" style={s.title}>Bookings</Text><Text style={s.muted}>{name}</Text>
    <Pressable accessibilityRole="button" style={s.primary} onPress={()=>{Keyboard.dismiss();router.push({pathname:"/(office)/bookings/[businessId]/new",params:{businessId,returnTo:"bookings"}} as never);}}>
      <DashboardIcon name="plus" color={c.onPrimarySurface} size={20}/><Text style={s.primaryText}>New Booking</Text>
    </Pressable>
    {filters.custodyOnly?<Pressable accessibilityRole="button" style={s.clear} onPress={()=>{const next=defaultBookingFilters();setQuery("");setFilters(next);save(next,"");}}><Text style={s.link}>‹ Back to operational bookings</Text></Pressable>:<>
    <View style={s.segment}>{(["list","calendar"] as const).map(v=><Pressable key={v} accessibilityRole="button" accessibilityState={{selected:view===v}} onPress={()=>switchView(v)} style={view===v?s.selectedSegment:s.segmentItem}>
      <DashboardIcon name={v==="list"?"bookings":"calendar"} color={view===v?c.blue:c.muted} size={19}/><Text style={view===v?s.link:s.muted}>{v==="list"?"List":"Calendar"}</Text>
    </Pressable>)}</View>
    <View style={s.searchRow}><TextInput accessibilityLabel="Search bookings" placeholder="Search bookings" placeholderTextColor={c.muted}
      value={query} onChangeText={setQuery} returnKeyType="search" style={s.input} autoCapitalize="none"/>
      <Pressable accessibilityRole="button" accessibilityLabel={"Filters"+(count?", "+count+" active":"")} onPress={()=>{Keyboard.dismiss();setSheet(true);}} style={s.filterButton}>
        <Text style={s.link}>Filters{count?" · "+count:""}</Text>
      </Pressable></View>
    {view==="list"&&result.data?.pages[0]?.hasOutstandingCustody===true?<Pressable accessibilityRole="button" style={s.clear} onPress={openCustody}><Text style={{...s.link,color:c.warning}}>Outstanding custody · Review</Text></Pressable>:
      view==="list"&&result.data?.pages[0]&&result.data.pages[0].hasOutstandingCustody===undefined?<Pressable accessibilityRole="button" style={s.clear} onPress={()=>void result.refetch()}><Text style={s.muted}>Custody status unavailable · Retry</Text></Pressable>:null}
    {count>0?<Pressable accessibilityRole="button" onPress={clear} style={s.clear}><Text style={s.link}>Clear filters</Text></Pressable>:null}</>}
    {result.isFetching&&!result.isLoading&&!result.isFetchingNextPage?<Text style={s.muted}>Refreshing bookings…</Text>:null}
  </View>;
  return <SafeAreaView style={s.safe} edges={["top","left","right"]}>
    {view==="calendar"&&calendar.selected?<BookingCalendar businessId={businessId} userId={userId} role={role} filters={filters} timezone={calendar.timezone} mode={mode} selected={calendar.selected} month={calendar.month} onChange={changeCalendar} onOpen={open} onAssign={assign} header={header}/>:<FlatList ref={list} data={unavailable||validating?[]:rows} keyExtractor={row=>row.key} keyboardShouldPersistTaps="handled"
      contentContainerStyle={s.content} ListHeaderComponent={header} stickyHeaderIndices={[0]}
      renderItem={({item})=>item.kind==="heading"?<Text accessibilityRole="header" style={s.day}>{item.date}</Text>:<BookingListCard item={item.item} timezone={timezone} onPress={()=>open(item.item)} onAssign={item.item.jobId?type=>assign(item.item.jobId!,type):undefined}/>}
      onScroll={event=>{if(restore.current)return;offset.current=event.nativeEvent.contentOffset.y;saved.current={...saved.current,filters,query,offset:offset.current};saveBookingView(key,saved.current);}}
      scrollEventThrottle={100} onContentSizeChange={()=>{if(restore.current&&rows.length&&!unavailable&&!validating){restore.current=false;requestAnimationFrame(()=>list.current?.scrollToOffset({offset:offset.current,animated:false}));}}}
      onEndReached={()=>{if(result.hasNextPage&&!result.isFetchingNextPage)void result.fetchNextPage();}} onEndReachedThreshold={.4}
      refreshControl={<RefreshControl refreshing={result.isRefetching&&!result.isFetchingNextPage} onRefresh={()=>void result.refetch()} tintColor={c.blue} colors={[c.blue]}/>}
      ListEmptyComponent={result.isLoading||validating?<ActivityIndicator color={c.blue} style={s.notice}/>:result.isLoadingError||unavailable?
        <View style={s.notice}><Text accessibilityRole="alert" style={s.text}>Bookings could not be loaded.</Text><Pressable style={s.clear} onPress={()=>void result.refetch()}><Text style={s.link}>Try again</Text></Pressable></View>:
        <View style={s.notice}><Text style={s.heading}>No bookings found</Text><Text style={s.muted}>Try a different search or filter.</Text></View>}
      ListFooterComponent={result.isFetchingNextPage?<ActivityIndicator color={c.blue}/>:result.isFetchNextPageError?<Pressable style={s.clear} onPress={()=>void result.fetchNextPage()}><Text style={s.link}>Retry loading more</Text></Pressable>:undefined}
    />}
    {sheet?<FilterSheet initial={filters} calendar={view==="calendar"} financial={financial} businessId={businessId} userId={userId} onClose={()=>setSheet(false)} onApply={apply}/>:null}
  <TechnicianAssignmentSheet entry={assignment} businessId={businessId} userId={userId} onClose={()=>setAssignment(null)}/>
    </SafeAreaView>;
}
function FilterSheet({initial,calendar,financial,businessId,userId,onClose,onApply}:{initial:BookingListFilters;calendar:boolean;financial:boolean;businessId:string;userId:string;onClose:()=>void;onApply:(f:BookingListFilters)=>void}){
  const s=useStyles(),[draft,setDraft]=useState(initial);
  const employees=useQuery({queryKey:tenantQueryKey(userId,businessId,"assignable-employees"),queryFn:({signal})=>mobileAssignableEmployees(businessId,signal),retry:false});
  const update=(value:Partial<BookingListFilters>)=>setDraft(d=>({...d,...value}));
  const choices=<T extends string,>(title:string,values:readonly T[],selected:T|undefined,choose:(v:T|undefined)=>void,label:(v:T)=>string=bookingListLabel)=>
    <View style={s.group}><Text style={s.heading}>{title}</Text><View style={s.chips}>{values.map(v=><Pressable key={v} accessibilityRole="button" accessibilityState={{selected:selected===v}}
      onPress={()=>choose(selected===v?undefined:v)} style={[s.chip,selected===v&&s.chipActive]}><Text style={selected===v?s.link:s.text}>{label(v)}</Text></Pressable>)}</View></View>;
  const valid=draft.range!=="custom"||!!draft.from&&!!draft.to&&isoDateSchema.safeParse(draft.from).success&&isoDateSchema.safeParse(draft.to).success&&draft.from<=draft.to;
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}><View style={s.overlay}><View style={s.sheet}>
    <Text accessibilityRole="header" style={s.heading}>Booking filters</Text>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.sheetContent}>
      {calendar?<Text style={s.muted}>Calendar uses the selected month or day. List date filters are preserved.</Text>:choices("Date",["upcoming","today","past","custom","all"] as const,draft.range,v=>update({range:v??"upcoming"}))}
      {!calendar&&draft.range==="custom"?<View style={s.group}>{(["from","to"] as const).map(field=><TextInput key={field} accessibilityLabel={field+" date"} placeholder={field+" YYYY-MM-DD"} placeholderTextColor="#718096" style={s.field} value={draft[field]??""} onChangeText={v=>update({[field]:v})}/>)}</View>:null}
      <View style={s.group}><Text style={s.heading}>Visibility</Text>
        {([['includeInactive','Include historical bookings'],['includeTest','Include test bookings']] as const).map(([key,label])=><Pressable key={key} accessibilityRole="button" accessibilityState={{selected:!!draft[key]}} style={[s.chip,draft[key]&&s.chipActive]} onPress={()=>update({[key]:!draft[key]})}><Text style={s.text}>{draft[key]?"✓ ":""}{label}</Text></Pressable>)}
      </View>
      {choices("Booking status",bookingListStatuses,draft.status,status=>update({status}),bookingStatusLabel)}
      {financial?choices("Payment status",bookingPaymentStatuses,draft.payment,payment=>update({payment})):null}
      {choices("Operation",["delivery","pickup"] as const,draft.operation,operation=>update({operation}))}
      {choices("Operation status",operationStatuses,draft.operationStatus,operationStatus=>update({operationStatus}))}
      <View style={s.group}><Text style={s.heading}>Assignment</Text>
        <Pressable accessibilityRole="button" accessibilityState={{selected:!!draft.unassigned}} style={[s.chip,draft.unassigned&&s.chipActive]} onPress={()=>update({unassigned:!draft.unassigned,employee:undefined})}><Text style={s.text}>Unassigned operations</Text></Pressable>
        {employees.data?.employees.map(e=><Pressable key={e.id} accessibilityRole="button" accessibilityState={{selected:draft.employee===e.id}} style={[s.chip,draft.employee===e.id&&s.chipActive]} onPress={()=>update({employee:draft.employee===e.id?undefined:e.id,unassigned:false})}><Text style={s.text}>{e.displayName}</Text></Pressable>)}
        {employees.isError?<Text style={s.muted}>Employee list unavailable.</Text>:null}
      </View>
    </ScrollView>
    <Pressable accessibilityRole="button" disabled={!valid} style={[s.primary,!valid&&{opacity:.5}]} onPress={()=>onApply(draft)}><Text style={s.primaryText}>Apply filters</Text></Pressable>
    <Pressable accessibilityRole="button" style={s.clear} onPress={onClose}><Text style={s.link}>Cancel</Text></Pressable>
  </View></View></Modal>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
  safe:{flex:1,backgroundColor:c.background},content:{padding:20,gap:12,paddingBottom:28},header:{gap:6,backgroundColor:c.background,paddingBottom:4},
  title:{fontSize:25,fontWeight:"700",color:c.navy},heading:{fontSize:19,fontWeight:"700",color:c.navy},
  text:{fontSize:15,color:c.navy},muted:{fontSize:14,color:c.muted},link:{fontSize:15,fontWeight:"700",color:c.blue},
  primary:{minHeight:48,backgroundColor:c.primarySurface,borderRadius:14,alignItems:"center",justifyContent:"center",flexDirection:"row",gap:8},
  primaryText:{fontSize:16,fontWeight:"700",color:c.onPrimarySurface},
  segment:{flexDirection:"row",backgroundColor:c.card,borderColor:c.border,borderWidth:1,borderRadius:14,padding:3},
  selectedSegment:{flex:1,minHeight:48,backgroundColor:c.softBlue,borderRadius:11,alignItems:"center",justifyContent:"center",flexDirection:"row",gap:6},
  segmentItem:{flex:1,minHeight:48,alignItems:"center",justifyContent:"center",flexDirection:"row",gap:6},
  searchRow:{flexDirection:"row",gap:8},input:{flex:1,minWidth:0,minHeight:48,borderWidth:1,borderColor:c.border,borderRadius:13,backgroundColor:c.card,color:c.navy,paddingHorizontal:12,fontSize:16},
  filterButton:{minHeight:48,borderWidth:1,borderColor:c.border,borderRadius:13,backgroundColor:c.card,justifyContent:"center",paddingHorizontal:12},
  clear:{minHeight:48,justifyContent:"center",alignSelf:"flex-start"},day:{fontSize:16,fontWeight:"700",color:c.navy,marginTop:8},
  notice:{padding:20,gap:8,alignItems:"center"},overlay:{flex:1,justifyContent:"flex-end",backgroundColor:"#0007"},
  sheet:{maxHeight:"90%",backgroundColor:c.card,borderTopLeftRadius:24,borderTopRightRadius:24,padding:20,gap:12},
  sheetContent:{gap:16,paddingBottom:12},group:{gap:8},chips:{flexDirection:"row",flexWrap:"wrap",gap:6},
  chip:{minHeight:48,justifyContent:"center",paddingHorizontal:12,borderWidth:1,borderColor:c.border,borderRadius:20},
  chipActive:{backgroundColor:c.softBlue,borderColor:c.blue},field:{minHeight:48,borderWidth:1,borderColor:c.border,borderRadius:12,color:c.navy,paddingHorizontal:12},
}));
