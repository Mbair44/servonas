import {useEffect,useRef,useState} from "react";
import {ActivityIndicator,KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import type {AssignmentContext,AssignmentRequest,AssignmentTarget} from "@servonas/shared";
import {mobileAssignmentAvailability,mobileAssignmentContext,mobileSaveAssignment} from "../lib/api";
import {tenantQueryKey} from "../lib/queryState";
import {bookingWindowLabel} from "../lib/booking-list-state";
import {createThemedStyles,useAppTheme} from "./theme-provider";

export type AssignmentEntry={jobId:string;target:AssignmentTarget};
export function assignmentLabel(target:AssignmentTarget){return target==="both"?"Delivery and pickup":target==="job"?"Job":target==="delivery"?"Delivery":"Pickup";}
export function TechnicianAssignmentSheet({entry,businessId,userId,onClose}:{entry:AssignmentEntry|null;businessId:string;userId:string;onClose:()=>void}){
  if(!entry)return null;
  return <AssignmentSession key={businessId+":"+entry.jobId+":"+entry.target} entry={entry} businessId={businessId} userId={userId} onClose={onClose}/>;
}
function AssignmentSession({entry,businessId,userId,onClose}:{entry:AssignmentEntry;businessId:string;userId:string;onClose:()=>void}){
  const s=useStyles(),{colors:c}=useAppTheme(),client=useQueryClient();
  const [target,setTarget]=useState(entry.target),[selected,setSelected]=useState<string|null>(null),[search,setSearch]=useState(""),
    [chosen,setChosen]=useState(false),[confirm,setConfirm]=useState(false),[message,setMessage]=useState<string|null>(null),[done,setDone]=useState(false);
  const initialized=useRef(false);
  const request=useRef<{payload:string;id:string}|null>(null),busy=useRef(false);
  const key=tenantQueryKey(userId,businessId,"technician-assignment",entry.jobId);
  const context=useQuery({queryKey:key,queryFn:({signal})=>mobileAssignmentContext(businessId,entry.jobId,signal),retry:false,staleTime:0,refetchOnMount:"always"});
  const data=context.data;
  const available=useQuery({queryKey:tenantQueryKey(userId,businessId,"technician-availability",JSON.stringify([entry.jobId,target,selected])),
    queryFn:({signal})=>mobileAssignmentAvailability(businessId,entry.jobId,target,selected!,signal),
    enabled:!!selected&&!done,retry:false,staleTime:0});
  const initializedTarget=useRef<AssignmentTarget|null>(null);
  useEffect(()=>{
    if(!data)return;
    if(!initialized.current){
      initialized.current=true;
      if(entry.target==="job"&&data.windows.some(w=>w.type==="delivery")){
        setTarget(data.windows.find(w=>w.type==="delivery"&&!w.assignments.some(a=>a.role==="primary"))?"delivery":
          data.windows.find(w=>w.type==="pickup"&&!w.assignments.some(a=>a.role==="primary"))?"pickup":"delivery");
        return;
      }
    }
    if(initializedTarget.current===target)return;
    initializedTarget.current=target;
    const window=data.windows.find(w=>w.type===(target==="both"?"delivery":target));
    const primary=window?.assignments.find(a=>a.role==="primary")?.technicianId??null;
    setSelected(target==="both"&&data.windows.find(w=>w.type==="pickup")?.assignments.find(a=>a.role==="primary")?.technicianId!==primary?null:primary);
    setChosen(false);
    setConfirm(false);setMessage(null);request.current=null;
  },[data,target,entry.target]);
  const mutation=useMutation({retry:false,mutationFn:(input:AssignmentRequest)=>mobileSaveAssignment(businessId,entry.jobId,input),
    onSuccess:async result=>{
      await client.invalidateQueries({queryKey:["tenant",userId,businessId]});
      if(result.results.every(r=>r.ok)){setDone(true);setMessage("Assignment saved.");}
      else{setMessage(result.results.map(r=>assignmentLabel(r.type)+": "+(r.ok?"Saved":r.message??"Could not save")).join("\n"));setConfirm(false);}
    },
    onError:error=>{setMessage(error instanceof Error?error.message:"Assignment could not be saved.");},
    onSettled:()=>{busy.current=false;}
  });
  const types=target==="both"?["delivery","pickup"] as const:[target];
  const windows=types.map(type=>data?.windows.find(w=>w.type===type));
  const valid=chosen&&windows.every(w=>w?.editable)&&(!selected||available.isSuccess&&!available.isFetching&&!available.data.conflict);
  const save=()=>{
    if(!data||!valid||busy.current)return;
    const expected=windows.map(w=>({type:w!.type,primaryId:w!.assignments.find(a=>a.role==="primary")?.technicianId??null}));
    const payload=JSON.stringify([target,selected,expected]);
    if(request.current?.payload!==payload)request.current={payload,id:Crypto.randomUUID()};
    busy.current=true;setMessage(null);
    mutation.mutate({target,technicianId:selected,expected,requestId:request.current.id});
  };
  const changeTarget=(t:AssignmentTarget)=>{setTarget(t);setSearch("");setDone(false);};
  const choose=(id:string|null)=>{setSelected(id);setChosen(true);setConfirm(false);setMessage(null);};
  const close=()=>{if(!busy.current)onClose();};
  return <Modal transparent visible animationType="slide" onRequestClose={close}>
    <KeyboardAvoidingView style={s.overlay} behavior={Platform.OS==="ios"?"padding":undefined}>
      <Pressable accessibilityLabel="Close assignment" onPress={close} style={s.backdrop}/>
      <SafeAreaView edges={["bottom"]} style={s.sheet}>
        <View style={s.header}><View style={s.grow}><Text accessibilityRole="header" style={s.title}>Assign technician</Text>
          <Text style={s.muted}>{data?`Job #${data.jobNumber} · ${data.title}`:"Job assignment"}</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={s.icon}><Text style={s.link}>✕</Text></Pressable></View>
        {context.isLoading?<View style={s.notice}><ActivityIndicator color={c.blue}/><Text style={s.muted}>Loading assignments…</Text></View>:
         context.isError||!data?<View style={s.notice}><Text style={s.body}>Assignments unavailable.</Text><Pressable style={s.button} onPress={()=>void context.refetch()}><Text style={s.link}>Try again</Text></Pressable></View>:
         done?<View style={s.notice}><Text accessibilityRole="alert" style={s.body}>{message}</Text><Pressable style={s.primary} onPress={close}><Text style={s.primaryText}>Done</Text></Pressable></View>:
         <AssignmentContents {...{s,data,target,selected,chosen,search,setSearch,changeTarget,choose,confirm,setConfirm,message,valid,windows,save}}
           availability={available.isFetching&&selected?"Checking schedule…":available.isError&&selected?"Schedule could not be checked.":selected?available.data?.conflict??null:null}
           retryAvailability={()=>void available.refetch()} pending={mutation.isPending}/>}
      </SafeAreaView>
    </KeyboardAvoidingView>
  </Modal>;
}
type Styles=ReturnType<typeof useStyles>;
function AssignmentContents({s,data,target,selected,chosen,search,setSearch,changeTarget,choose,confirm,setConfirm,message,valid,windows,save,availability,retryAvailability,pending}:{
  s:Styles;data:AssignmentContext;target:AssignmentTarget;selected:string|null;chosen:boolean;search:string;setSearch:(v:string)=>void;
  changeTarget:(t:AssignmentTarget)=>void;choose:(id:string|null)=>void;confirm:boolean;setConfirm:(v:boolean)=>void;message:string|null;
  valid:boolean|undefined;windows:(AssignmentContext["windows"][number]|undefined)[];save:()=>void;availability:string|null|undefined;retryAvailability:()=>void;pending:boolean;
}){
  const operations=(["delivery","pickup"] as const).filter(t=>data.windows.some(w=>w.type===t));
  const targets:AssignmentTarget[]=[...operations,...(operations.length===2?["both" as const]:[]),"job"];
  const name=(id:string|null)=>id?data.employees.find(e=>e.id===id)?.name??"Previously assigned technician":"Unassigned";
  return <>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
      <View style={s.wrap}>{targets.map(t=><Pressable key={t} disabled={pending} accessibilityRole="button" accessibilityState={{selected:target===t}} onPress={()=>changeTarget(t)} style={[s.chip,target===t&&s.selected]}><Text style={s.link}>{assignmentLabel(t)}</Text></Pressable>)}</View>
      {windows.map((w,i)=>w?<View key={w.type} style={s.info}>
        <Text style={s.heading}>{assignmentLabel(w.type)}</Text>
        <Text style={s.muted}>{w.confirmed?"Scheduled":"Suggested · unconfirmed"} · {bookingWindowLabel(w.startsAt,w.endsAt,data.timezone)}</Text>
        <Text style={s.body}>Primary · {name(w.assignments.find(a=>a.role==="primary")?.technicianId??null)}</Text>
        {w.assignments.filter(a=>a.role==="secondary").map(a=><Text key={a.id} style={s.muted}>Helper · {name(a.technicianId)}</Text>)}
        {!w.editable?<Text style={s.muted}>This operation is closed.</Text>:null}
      </View>:<Text key={i} style={s.muted}>Operation unavailable.</Text>)}
      {target==="job"&&data.windows.length>1?<Text style={s.muted}>Job assignment also updates inherited operation assignments. Explicit operation assignments stay unchanged.</Text>:null}
      <Text style={s.heading}>{confirm?"Review assignment":"Eligible technicians"}</Text>
      {confirm?<Text style={s.body}>{assignmentLabel(target)} → {name(selected)}</Text>:<>
        <TextInput accessibilityLabel="Search technicians" placeholder="Search by name" placeholderTextColor="#8492a6" style={s.input} value={search} onChangeText={setSearch}/>
        {target==="job"&&windows.some(w=>w?.assignments.some(a=>a.role==="secondary"))?
          <Text style={s.muted}>Remove job helpers in the web app before unassigning the primary.</Text>:
          <Pressable accessibilityRole="button" accessibilityState={{selected:selected===null&&chosen}} onPress={()=>choose(null)} style={[s.option,selected===null&&chosen&&s.selected]}><Text style={s.body}>Unassign primary</Text></Pressable>}
        {data.employees.filter(e=>e.name.toLowerCase().includes(search.trim().toLowerCase())).map(e=><Pressable key={e.id} accessibilityRole="button" accessibilityState={{selected:selected===e.id}} onPress={()=>choose(e.id)} style={[s.option,selected===e.id&&s.selected]}><Text style={s.body}>{e.name}</Text><Text style={s.link}>{selected===e.id?"✓":""}</Text></Pressable>)}
        {!data.employees.filter(e=>e.name.toLowerCase().includes(search.trim().toLowerCase())).length?<Text style={s.muted}>No eligible technicians found.</Text>:null}
      </>}
      {availability?<View style={s.info}><Text accessibilityRole="alert" style={s.body}>{availability}</Text><Pressable onPress={retryAvailability} style={s.button}><Text style={s.link}>Check again</Text></Pressable></View>:null}
      {message?<Text accessibilityRole="alert" style={s.body}>{message}</Text>:null}
    </ScrollView>
    <View style={s.footer}>
      <Pressable accessibilityRole="button" disabled={!valid||pending} onPress={()=>confirm?save():setConfirm(true)} style={[s.primary,(!valid||pending)&&{opacity:.55}]}>
        <Text style={s.primaryText}>{pending?"Saving…":confirm?"Confirm assignment":"Review assignment"}</Text></Pressable>
      {confirm?<Pressable accessibilityRole="button" onPress={()=>setConfirm(false)} style={s.button}><Text style={s.link}>Back to selection</Text></Pressable>:null}
    </View>
  </>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
  overlay:{flex:1,justifyContent:"flex-end"},backdrop:{flex:1,backgroundColor:"#0008"},
  sheet:{backgroundColor:c.background,borderTopLeftRadius:24,borderTopRightRadius:24,maxHeight:"90%",flexShrink:1},
  header:{flexDirection:"row",alignItems:"center",padding:16,gap:8,borderBottomWidth:1,borderColor:c.border},
  grow:{flex:1},title:{fontSize:22,fontWeight:"800",color:c.navy},heading:{fontSize:17,fontWeight:"700",color:c.navy},
  body:{fontSize:16,color:c.navy},muted:{fontSize:14,color:c.muted},link:{fontSize:15,fontWeight:"700",color:c.blue},
  content:{padding:16,gap:10},wrap:{flexDirection:"row",flexWrap:"wrap",gap:8},chip:{minHeight:44,justifyContent:"center",paddingHorizontal:12,borderRadius:12,backgroundColor:c.card},
  selected:{backgroundColor:c.softBlue,borderColor:c.blue,borderWidth:1},info:{backgroundColor:c.card,borderWidth:1,borderColor:c.border,borderRadius:14,padding:12,gap:4},
  input:{minHeight:48,borderWidth:1,borderColor:c.border,borderRadius:12,paddingHorizontal:12,color:c.navy,backgroundColor:c.card},
  option:{minHeight:48,borderRadius:12,backgroundColor:c.card,paddingHorizontal:12,flexDirection:"row",justifyContent:"space-between",alignItems:"center"},
  footer:{padding:14,borderTopWidth:1,borderColor:c.border},primary:{minHeight:48,padding:12,backgroundColor:c.primarySurface,borderRadius:14,alignItems:"center",justifyContent:"center"},
  primaryText:{fontSize:16,fontWeight:"700",color:c.onPrimarySurface,textAlign:"center"},button:{minHeight:44,justifyContent:"center",alignItems:"center"},
  icon:{minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center"},notice:{padding:20,gap:12}
}));
