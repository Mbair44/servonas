import {useLocalSearchParams,useRouter} from "expo-router";
import {useQuery} from "@tanstack/react-query";
import {AppState,ScrollView,Text,Pressable} from "react-native";
import {useEffect,useState} from "react";
import {SafeAreaView} from "react-native-safe-area-context";
import {mobilePaymentFailures,mobileMe} from "../../../lib/api";
import {mobileMeQueryKey,tenantQueryKey} from "../../../lib/queryState";
export default function PaymentFailures(){
 const {businessId}=useLocalSearchParams<{businessId:string}>(),router=useRouter();
 const me=useQuery({queryKey:mobileMeQueryKey(),queryFn:({signal})=>mobileMe(signal)});
 const userId=me.data?.user.id;
 const data=useQuery({queryKey:tenantQueryKey(userId??"pending",businessId,"payment-failures"),queryFn:({signal})=>mobilePaymentFailures(businessId,userId!,signal),
  enabled:!!userId&&!!businessId,staleTime:0,gcTime:0,refetchOnMount:"always",retry:false});
 const [verified,setVerified]=useState<string|null>(null);
 const scope=userId&&businessId?`${userId}:${businessId}`:null;
 const refetch=data.refetch;
 useEffect(()=>{
  let live=true;
  const verify=()=>{if(scope)void refetch().then(result=>{if(live)setVerified(result.isSuccess&&!result.isError?scope:null);});};
  setVerified(null);
  if(AppState.currentState==="active")verify();
  const sub=AppState.addEventListener("change",state=>{setVerified(null);if(state==="active")verify();});
  return()=>{live=false;sub.remove();};
 },[scope,refetch]);
 const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
 return <SafeAreaView style={{flex:1}}><ScrollView contentContainerStyle={{padding:20,gap:14}}>
 <Text accessibilityRole="header" style={{fontSize:24,fontWeight:"700"}}>Payment failures</Text>
 {data.isError?<Pressable onPress={()=>void data.refetch()}><Text>Financial information unavailable. Retry.</Text></Pressable>:data.isLoading||verified!==scope?<Text>Checking financial access…</Text>:!data.data?
 <Pressable onPress={()=>void data.refetch()}><Text>Financial information unavailable. Retry.</Text></Pressable>:<>
 <Text>{data.data.summary.bookings} affected bookings · {money(data.data.summary.balanceCents)} outstanding</Text>
 {data.data.failures.map((f,i)=><Pressable key={f.bookingId+":"+f.verifiedAt+":"+i} accessibilityRole="button"
 onPress={()=>router.push({pathname:"/(office)/bookings/[businessId]/[bookingId]" as never,params:{businessId,bookingId:f.bookingId}} as never)}>
 <Text style={{fontWeight:"700"}}>Booking #{f.reference??f.bookingId.slice(0,8)}</Text>
 <Text>{f.reason} · {money(f.balanceCents)} outstanding</Text><Text>Review booking</Text></Pressable>)}
 <Text accessibilityRole="header" style={{fontWeight:"700"}}>Uncertain or pending</Text>
 {data.data.uncertain.map((o,i)=><Text key={o.jobId+":"+i}>Job {o.jobId.slice(0,8)} · {o.status.replaceAll("_"," ")}</Text>)}
 </>}
 </ScrollView></SafeAreaView>;
}
