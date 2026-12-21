import {useRef,useState} from "react";
import {Alert,Text} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {useLocalSearchParams,useRouter} from "expo-router";
import * as Crypto from "expo-crypto";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import type {RentalReturnItemReport} from "@servonas/shared";
import {useNavigation} from "../../../../components/navigation-provider";
import {createThemedStyles} from "../../../../components/theme-provider";
import {ErrorState,LoadingState,Screen} from "../../../../components/mobile-ui";
import {RentalPrimaryAction,RentalWorkspace} from "../../../../components/rental-workspace";
import {VerifyEquipmentSheet} from "../../../../components/verify-equipment-sheet";
import {mobileAssignedOperation,mobileMe,mobileRecordOperationReturn,mobileSaveRentalChecklist,mobileTransitionRentalOperation} from "../../../../lib/api";
import {mobileMeQueryKey,tenantQueryKey} from "../../../../lib/queryState";
import {rentalActionLabel} from "../../../../lib/rental-action-labels";
import {Linking} from "react-native";

export default function AssignedOperation(){
 const {businessId,operationId}=useLocalSearchParams<{businessId:string;operationId:string}>(),router=useRouter(),client=useQueryClient();
 const {state,workspace}=useNavigation(),s=useStyles();
 const me=useQuery({queryKey:mobileMeQueryKey(),queryFn:({signal})=>mobileMe(signal)});
 const allowed=state.phase==="ready"&&workspace?.id===businessId&&!!workspace.technicianEligible;
 const key=tenantQueryKey(me.data?.user.id??"pending",businessId,"assigned-operation",operationId);
 const result=useQuery({queryKey:key,queryFn:({signal})=>mobileAssignedOperation(businessId,operationId,signal),enabled:allowed&&!!me.data?.user.id,retry:false,staleTime:0,refetchOnMount:"always"});
 const [sheet,setSheet]=useState(false),[error,setError]=useState<string|null>(null);
 const request=useRef<{payload:string;id:string}|null>(null);
 const requestId=(payload:unknown)=>{const serialized=JSON.stringify(payload);if(request.current?.payload!==serialized)request.current={payload:serialized,id:Crypto.randomUUID()};return request.current.id;};
 const refresh=async()=>{request.current=null;await client.invalidateQueries({queryKey:["tenant",me.data?.user.id,businessId]});};
 const transition=useMutation({retry:false,mutationFn:({jobId,status}:{jobId:string;status:string})=>mobileTransitionRentalOperation(businessId,jobId,operationId,{status,requestId:requestId({status})}),onSuccess:refresh,
  onError:e=>Alert.alert("Operation unavailable",e instanceof Error?e.message:"Refresh and try again.")});
 const checklist=useMutation({retry:false,mutationFn:({jobId,input}:{jobId:string;input:{key:string;quantity:number;damaged:number;notes:string}})=>mobileSaveRentalChecklist(businessId,jobId,operationId,input),onSuccess:refresh,
  onError:e=>Alert.alert("Verification unavailable",e instanceof Error?e.message:"Refresh and try again.")});
 const record=useMutation({retry:false,mutationFn:(items?:RentalReturnItemReport[])=>{
  const ctx=result.data?.returnContext;if(!ctx)throw new Error("Return verification unavailable.");
  const payload=items?{outcome:"exception" as const,items}:{outcome:"returned" as const};
  return mobileRecordOperationReturn(businessId,operationId,{...payload,fingerprint:ctx.fingerprint,requestId:requestId(payload)});
 },onSuccess:async()=>{setSheet(false);setError(null);await refresh();},onError:e=>setError(e instanceof Error?e.message:"Return could not be recorded.")});
 if(!allowed||me.isError)return <SafeAreaView style={s.safe}><Screen><ErrorState message="Operation access is unavailable." onRetry={()=>router.back()}/></Screen></SafeAreaView>;
 if(me.isLoading||result.isLoading||result.isFetching)return <SafeAreaView style={s.safe}><LoadingState/></SafeAreaView>;
 if(result.isError||!result.data)return <SafeAreaView style={s.safe}><Screen><ErrorState message="Operation unavailable or access has changed." onRetry={()=>void result.refetch()}/></Screen></SafeAreaView>;
 const {detail,returnContext}=result.data,op=detail.operations[0],action=op?.assignedAction;
 const active=["confirmed","paid"].includes(detail.status),busy=transition.isPending||record.isPending||checklist.isPending;
 const proceed=()=>{
  if(!action||!detail.jobId||busy)return;
  if(op.type==="pickup"&&action.nextStatus==="completed"&&!returnContext?.returned){
   if(!returnContext?.manifest.length||returnContext.hasException){Alert.alert("Office review required","Physical return verification is unavailable or has an unresolved exception.");return;}
   setError(null);setSheet(true);return;
  }
  Alert.alert(rentalActionLabel(action.nextStatus,op.type)+"?","This uses the existing rental workflow.",[
   {text:"Cancel",style:"cancel"},{text:"Confirm",onPress:()=>transition.mutate({jobId:detail.jobId!,status:action.nextStatus})}]);
 };
 return <SafeAreaView style={s.safe}><Screen contentPaddingBottom={24}>
  <Text accessibilityRole="button" style={s.link} onPress={()=>router.canGoBack()?router.back():router.replace("/")}>‹ Back</Text>
  <RentalWorkspace detail={detail} assigned onContact={url=>void Linking.openURL(url).catch(()=>Alert.alert("Unable to open link"))}
   onMap={address=>void Linking.openURL("https://maps.google.com/?q="+encodeURIComponent(address)).catch(()=>Alert.alert("Unable to open map"))}
   onChecklist={active&&detail.jobId?(id,input)=>{if(id===operationId&&!busy)checklist.mutate({jobId:detail.jobId!,input});}:undefined}/>
 </Screen>
 <VerifyEquipmentSheet visible={sheet} context={returnContext} busy={record.isPending} error={error} onCancel={()=>{if(!record.isPending)setSheet(false);}} onConfirm={items=>record.mutate(items)}/>
 {active&&action?<RentalPrimaryAction disabled={busy} label={op.type==="pickup"&&action.nextStatus==="completed"&&!returnContext?.returned?"Verify equipment return":rentalActionLabel(action.nextStatus,op.type)} onPress={proceed}/>:null}
 </SafeAreaView>;
}
const useStyles=createThemedStyles(c=>({safe:{flex:1,backgroundColor:c.background},link:{color:c.blue,fontSize:16,fontWeight:"700" as const,minHeight:44}}));
