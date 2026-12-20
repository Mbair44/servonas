import {createThemedStyles,useAppTheme} from "../../../../components/theme-provider";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Platform, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { addJobNote, jobDetail, mobileMe, transitionJobStatus, mobileRentalCompletionPreview, mobileCompleteRental } from "../../../../lib/api";
import { mobileMeQueryKey, tenantQueryKey } from "../../../../lib/queryState";
import { ErrorState, LoadingState, Screen, StatusBadge } from "../../../../components/mobile-ui";
import type {RentalCompletionRequest,RentalReturnItemReport} from "@servonas/shared";
import {VerifyEquipmentSheet} from "../../../../components/verify-equipment-sheet";
import { RentalManifest } from "../../../../components/rental-manifest";
import { statusLabel, timeLabel } from "../../../../lib/presentation";

function noteRequestUuid(){
  return Crypto.randomUUID();
}

export default function JobDetail(){
  const styles=useStyles(); const {colors}=useAppTheme();
  const {businessId,jobId}=useLocalSearchParams<{businessId:string;jobId:string}>(),router=useRouter(),queryClient=useQueryClient();
  const [note,setNote]=useState(""),noteRequestId=useRef<string|null>(null);
  const statusRequestId=useRef<string|null>(null);
  const [sheetVisible,setSheetVisible]=useState(false),[sheetError,setSheetError]=useState<string|null>(null);
  const returnRequest=useRef<{payload:string;id:string}|null>(null);
  const me=useQuery({queryKey:mobileMeQueryKey(),queryFn:({signal})=>mobileMe(signal),retry:1});
  const detailKey=tenantQueryKey(me.data?.user.id??"pending",businessId,"job",jobId);
  const detail=useQuery({queryKey:detailKey,queryFn:({signal})=>jobDetail(businessId,jobId,signal),enabled:!!businessId&&!!jobId&&!!me.data?.user.id,retry:(attempt,error:any)=>error?.status===401||error?.status===403||error?.status===404?false:attempt<1});
  const returnPreview=useQuery({
    queryKey:tenantQueryKey(me.data?.user.id??"pending",businessId,"rental-completion",jobId),
    queryFn:({signal})=>mobileRentalCompletionPreview(businessId,jobId,signal),
    enabled:Boolean(me.data?.user.id&&detail.data?.permittedStatusTransitions.includes("completed")),
    retry:false,
  });
  const returnMutation=useMutation({
    mutationFn:(input:RentalCompletionRequest)=>mobileCompleteRental(businessId,jobId,input),
    retry:false,
    onSuccess:async result=>{
      setSheetVisible(false);setSheetError(null);returnRequest.current=null;
      await Promise.all([queryClient.invalidateQueries({queryKey:detailKey}),returnPreview.refetch()]);
      if(result.outcome==="exception_recorded")Alert.alert("Report saved","Equipment remains reserved for office review.");
    },
    onError:error=>setSheetError(error instanceof Error?error.message:"Equipment verification could not be saved."),
  });
  const noteMutation=useMutation({
    mutationFn:async()=>{
      const body=note.trim();
      if(!body)throw new Error("Enter a note before saving.");
      // Keep this UUID for every retry of the same text. It is discarded only
      // after success or a deliberate text change.
      noteRequestId.current??=noteRequestUuid();
      return addJobNote(businessId,jobId,{body,idempotencyKey:noteRequestId.current});
    },
    retry:false,
    onSuccess:async()=>{
      setNote("");
      noteRequestId.current=null;
      await queryClient.invalidateQueries({queryKey:detailKey});
    },
  });
  const statusMutation=useMutation({
    mutationFn:async({status,collectPayment}:{status:string;collectPayment?:boolean})=>{
      statusRequestId.current??=noteRequestUuid();
      return transitionJobStatus(businessId,jobId,{status:status as any,idempotencyKey:statusRequestId.current,expectedCurrentStatus:detail.data?.job.status,...(collectPayment!==undefined?{collectPayment}:{})});
    },
    retry:false,
    onSuccess:async()=>{
      statusRequestId.current=null;
      await Promise.all([
        queryClient.invalidateQueries({queryKey:detailKey}),
        queryClient.invalidateQueries({queryKey:["tenant",me.data?.user.id,businessId]}),
      ]);
    },
  });
  // A route may be reused while a user switches workspace or account. Local
  // mutation state must never cross that authorization boundary.
  useEffect(()=>{
    noteMutation.reset();
    statusMutation.reset();
    noteRequestId.current=null;
    statusRequestId.current=null;
    setNote("");setSheetVisible(false);setSheetError(null);returnRequest.current=null;
  },[businessId,jobId,me.data?.user.id]);
  if(me.isLoading||detail.isLoading)return <SafeAreaView style={styles.safe}><LoadingState/></SafeAreaView>;
  if(me.isError||detail.isError)return <SafeAreaView style={styles.safe}><Screen><Pressable accessibilityRole="button" onPress={()=>router.back()} style={styles.back}><Text style={styles.backText}>‹ Back</Text></Pressable><ErrorState message={(detail.error??me.error as Error)?.status===404?"This job is unavailable or you no longer have access.":(detail.error??me.error as Error)?.message??"This job could not be loaded."} onRetry={()=>{void me.refetch();void detail.refetch();}}/></Screen></SafeAreaView>;
  const data=detail.data!,job=data.job,open=(url:string)=>Linking.openURL(url).catch(()=>Alert.alert("Unable to open link"));
  const submitReturn=(items?:RentalReturnItemReport[])=>{
    const context=returnPreview.data?.context;
    if(!context||returnMutation.isPending)return;
    const payload=JSON.stringify({fingerprint:context.fingerprint,items:items??null});
    if(returnRequest.current?.payload!==payload)returnRequest.current={payload,id:noteRequestUuid()};
    const requestId=returnRequest.current.id;
    setSheetError(null);
    returnMutation.mutate(items
      ?{requestId,fingerprint:context.fingerprint,outcome:"exception",items}
      :{requestId,fingerprint:context.fingerprint,outcome:"returned"});
  };
  const confirmStatus=(nextStatus:string)=>{
    if(nextStatus==="completed"&&returnPreview.data?.enabled){setSheetError(null);setSheetVisible(true);return;}
    if(nextStatus==="completed"){
      if(returnPreview.isError||returnPreview.isLoading){Alert.alert("Completion unavailable","Refresh equipment verification and try again.");return;}
      if(data.completionChargeAvailable){
        Alert.alert("Confirm & Complete Job","The authorized remaining balance can be collected now.",[
          {text:"Cancel",style:"cancel"},
          {text:"Complete without charging",onPress:()=>statusMutation.mutate({status:nextStatus,collectPayment:false})},
          {text:"Confirm & Complete Job",onPress:()=>statusMutation.mutate({status:nextStatus,collectPayment:true})},
        ]);
        return;
      }
      Alert.alert("Confirm & Complete Job","Complete this job?",[{text:"Cancel",style:"cancel"},{text:"Confirm & Complete Job",onPress:()=>statusMutation.mutate({status:nextStatus})}]);
      return;
    }
    const consequence=nextStatus==="confirmed"?"This follows the same customer-confirmation notification workflow as the web app.":nextStatus==="en_route"?"This follows the existing on-the-way notification and customer SMS workflow.":nextStatus==="completed"?"This follows the existing completion workflow, including remaining-balance invoice/billing processing. Billing follows the configured authorization policy.":"This follows the same status workflow as the web app.";
    Alert.alert(`Mark job ${statusLabel(nextStatus as any)}?`,consequence,[{text:"Cancel",style:"cancel"},{text:"Update status",onPress:()=>statusMutation.mutate({status:nextStatus})}]);
  };
  return <SafeAreaView style={styles.safe}><KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS==="ios"?"padding":"height"} keyboardVerticalOffset={0}><Screen refreshing={detail.isFetching} onRefresh={()=>detail.refetch()}>
    <Pressable accessibilityRole="button" onPress={()=>router.back()} style={styles.back}><Text style={styles.backText}>‹ Back to jobs</Text></Pressable>
    <View style={styles.hero}><View style={styles.heroTop}><Text style={styles.number}>JOB #{job.jobNumber}</Text><StatusBadge status={job.status}/></View><Text style={styles.title}>{job.title}</Text><Text style={styles.service}>{job.service?.name??"Service details"}</Text></View>
    <Section label="Schedule"><Text style={styles.detail}>{timeLabel(job.startsAt)}</Text>{job.endsAt?<Text style={styles.muted}>Ends {timeLabel(job.endsAt)}</Text>:null}{job.arrivalWindowStart&&job.arrivalWindowEnd?<Text style={styles.muted}>Arrival window: {timeLabel(job.arrivalWindowStart)} – {timeLabel(job.arrivalWindowEnd)}</Text>:null}</Section>
    {job.customer?<Section label="Customer"><Text style={styles.detail}>{job.customer.displayName}</Text>{job.customer.phone?<Pressable accessibilityRole="link" onPress={()=>open(`tel:${job.customer!.phone}`)}><Text style={styles.link}>{job.customer.phone}</Text></Pressable>:<Text style={styles.muted}>No phone number on file</Text>}{data.assignment.role?<Pressable accessibilityRole="button" onPress={()=>router.push({pathname:"/(office)/messages/[businessId]" as never,params:{businessId,conversationKey:`customer:${job.customer!.id}`}} as never)} style={styles.messageButton}><Text style={styles.messageButtonText}>Message customer</Text></Pressable>:null}</Section>:null}
    {job.serviceAddress?<Section label="Service address"><Pressable accessibilityRole="link" onPress={()=>open(`https://maps.apple.com/?q=${encodeURIComponent(job.serviceAddress!)}`)}><Text style={styles.link}>{job.serviceAddress}</Text></Pressable></Section>:null}
    {data.rentalManifest?<RentalManifest manifest={data.rentalManifest}/>:null}
    {data.rentalSetup?<Section label="Setup and teardown">{data.rentalSetup.required?<><Text style={styles.detail}>{data.rentalSetup.name} required</Text>{data.rentalSetup.description?<Text style={styles.muted}>{data.rentalSetup.description}</Text>:null}{data.rentalSetup.equipment.map(item=><Text key={item.inventoryItemId} style={styles.detail}>{item.name} × {item.quantity} · Set up and tear down</Text>)}</>:<Text style={styles.detail}>No setup or teardown service is required. Deliver and collect equipment stacked.</Text>}</Section>:null}
    {!data.rentalManifest&&data.electricalPickup?.length?<Section label="Electrical pickup"><Text style={{color:colors.navy}}>For pickup assignments</Text>{data.electricalPickup.map((line,index)=><Text key={index} style={styles.detail}>{line}</Text>)}</Section>:null}
    {!data.rentalManifest&&data.electrical?.length?<Section label="Electrical setup">{data.electrical.map((line,index)=><Text key={index} style={styles.detail}>{line}</Text>)}</Section>:null}
    {job.description?<Section label="Instructions"><Text style={styles.detail}>{job.description}</Text></Section>:null}
    <Section label="Assignment"><Text style={styles.detail}>{data.assignment.role==="primary"?"Primary technician":data.assignment.role==="helper"?"Helper technician":"Office access"}</Text><Text style={styles.muted}>{data.assignment.allowedActions.length?`Available actions: ${data.assignment.allowedActions.map(action=>action.replaceAll("_"," ")).join(", ")}.`:"Read-only details"}</Text></Section>
    <Section label="Payment"><Text style={styles.detail}>{({no_payment_required:"No payment required",fully_paid:"Payment confirmed",outstanding_balance:"Outstanding balance",payment_required_before_delivery:"Payment required before delivery",office_attention_required:"Office attention required",financial_state_unavailable:"Unable to verify payment — Contact office"} as Record<string,string>)[data.payment.state]}</Text>{data.payment.collectionAuthorized&&data.payment.authorizedAmountCents>0?<Text style={styles.muted}>Cash/check collection is authorized for ${(data.payment.authorizedAmountCents/100).toFixed(2)}.</Text>:null}</Section>
    {data.permittedStatusTransitions.includes("completed")&&
      <Section label="Completion"><Pressable accessibilityRole="button" style={styles.statusButton}
        disabled={returnPreview.isLoading||returnPreview.isError||statusMutation.isPending} onPress={()=>{if(returnPreview.data?.enabled){setSheetError(null);setSheetVisible(true);}else confirmStatus("completed");}}><Text style={styles.statusButtonText}>Complete Job</Text></Pressable></Section>}
    <VerifyEquipmentSheet visible={sheetVisible} context={returnPreview.data?.context??null}
      busy={returnMutation.isPending} error={sheetError} onCancel={()=>{if(!returnMutation.isPending)setSheetVisible(false);}} onConfirm={submitReturn}/>
    {data.permittedStatusTransitions.some(s=>s!=="completed")?<Section label="Update status"><Text style={styles.muted}>Changes use the same authorized workflow as the web app.</Text><View style={styles.statusActions}>{data.permittedStatusTransitions.filter(s=>s!=="completed").map(status=><Pressable key={status} accessibilityRole="button" disabled={statusMutation.isPending} onPress={()=>confirmStatus(status)} style={[styles.statusButton,statusMutation.isPending&&styles.disabled]}><Text style={styles.statusButtonText}>{statusLabel(status)}</Text></Pressable>)}</View>{statusMutation.isError?<Text accessibilityLiveRegion="polite" style={styles.error}>{statusMutation.error instanceof Error?statusMutation.error.message:"The status could not be updated."}</Text>:null}{statusMutation.isPending?<Text style={styles.muted}>Updating status…</Text>:null}</Section>:null}
    <Section label="Job notes">
      {data.notes.length?data.notes.map(item=><View style={styles.note} key={item.id}><Text style={styles.noteAuthor}>{item.authorName}</Text><Text style={styles.noteBody}>{item.body}</Text><Text style={styles.muted}>{timeLabel(item.createdAt)}</Text></View>):<Text style={styles.muted}>No job notes yet.</Text>}
      {data.assignment.allowedActions.includes("add_note")?<View style={styles.composer}>
        <TextInput accessibilityLabel="Add technician note" multiline maxLength={4000} editable={!noteMutation.isPending} onChangeText={(value)=>{if(value!==note)noteRequestId.current=null;setNote(value);}} placeholder="Add technician note" placeholderTextColor={colors.muted} style={styles.noteInput} value={note}/>
        {noteMutation.isError?<Text accessibilityLiveRegion="polite" style={styles.error}>{noteMutation.error instanceof Error?noteMutation.error.message:"The note could not be saved."}</Text>:null}
        <Pressable accessibilityRole="button" disabled={!note.trim()||noteMutation.isPending} onPress={()=>noteMutation.mutate()} style={[styles.noteButton,(!note.trim()||noteMutation.isPending)&&styles.disabled]}>{noteMutation.isPending?<ActivityIndicator color="#fff"/>:<Text style={styles.noteButtonText}>{noteMutation.isError?"Retry note":"Add note"}</Text>}</Pressable>
      </View>:null}
    </Section>
  </Screen></KeyboardAvoidingView></SafeAreaView>;
}
function Section({label,children}:{label:string;children:React.ReactNode}){const styles=useStyles();return <View style={styles.section}><Text style={styles.label}>{label}</Text>{children}</View>;}
const useStyles=createThemedStyles(colors=>StyleSheet.create({safe:{flex:1,backgroundColor:colors.background},keyboard:{flex:1},back:{minHeight:44,justifyContent:"center",alignSelf:"flex-start"},backText:{color:colors.blue,fontSize:16,fontWeight:"800"},hero:{backgroundColor:colors.card,borderRadius:16,borderWidth:1,borderColor:colors.border,padding:18,gap:7},heroTop:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:8},number:{fontSize:13,fontWeight:"800",color:colors.muted},title:{fontSize:27,lineHeight:33,fontWeight:"800",color:colors.navy},service:{fontSize:15,color:colors.muted},section:{backgroundColor:colors.card,borderRadius:16,borderWidth:1,borderColor:colors.border,padding:17,gap:7},label:{fontSize:13,fontWeight:"800",letterSpacing:.6,textTransform:"uppercase",color:colors.muted},detail:{fontSize:16,lineHeight:23,color:colors.navy},muted:{fontSize:14,lineHeight:20,color:colors.muted},link:{fontSize:16,lineHeight:23,fontWeight:"700",color:colors.blue},messageButton:{marginTop:5,borderRadius:10,backgroundColor:colors.softBlue,borderWidth:1,borderColor:colors.border,paddingVertical:10,alignItems:"center"},messageButtonText:{color:colors.blue,fontWeight:"800"},note:{borderTopWidth:1,borderColor:colors.border,paddingTop:10,gap:4},noteAuthor:{fontSize:15,fontWeight:"800",color:colors.navy},noteBody:{fontSize:15,lineHeight:22,color:colors.navy},composer:{gap:10,paddingTop:8},noteInput:{minHeight:92,borderWidth:1,borderColor:colors.border,borderRadius:12,padding:12,textAlignVertical:"top",fontSize:16,lineHeight:22,color:colors.navy},noteButton:{minHeight:44,alignItems:"center",justifyContent:"center",backgroundColor:colors.blue,borderRadius:10,paddingHorizontal:16},noteButtonText:{color:colors.onPrimary,fontWeight:"800",fontSize:16},statusActions:{flexDirection:"row",flexWrap:"wrap",gap:8,paddingTop:4},statusButton:{minHeight:40,justifyContent:"center",paddingHorizontal:13,borderRadius:10,backgroundColor:colors.softBlue,borderWidth:1,borderColor:colors.border},statusButtonText:{fontSize:14,fontWeight:"800",color:colors.blue},disabled:{opacity:.55},error:{fontSize:14,lineHeight:20,color:colors.danger}}));
