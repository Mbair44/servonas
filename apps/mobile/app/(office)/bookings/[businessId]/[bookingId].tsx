import {useState} from "react";
import {TechnicianAssignmentSheet,type AssignmentEntry} from "../../../../components/technician-assignment-sheet";
import {nextRentalAction} from "@servonas/shared";
import {Alert,Linking,Pressable,SafeAreaView,StyleSheet,Text} from "react-native";
import {useLocalSearchParams,useRouter} from "expo-router";
import {useQuery} from "@tanstack/react-query";
import {useNavigation} from "../../../../components/navigation-provider";
import {createThemedStyles} from "../../../../components/theme-provider";
import {ErrorState,LoadingState,Screen} from "../../../../components/mobile-ui";
import {RentalPrimaryAction,RentalWorkspace} from "../../../../components/rental-workspace";
import {mobileRentalDetail} from "../../../../lib/api";
import {tenantQueryKey} from "../../../../lib/queryState";
export default function BookingDetail(){
  const {businessId,bookingId}=useLocalSearchParams<{businessId:string;bookingId:string}>(),router=useRouter(),{state,workspace}=useNavigation(),s=useStyles();
  const [assignment,setAssignment]=useState<AssignmentEntry|null>(null);
  const allowed=state.phase==="ready"&&workspace?.id===businessId&&["owner","admin","manager"].includes(workspace.membershipRole);
  const detail=useQuery({queryKey:tenantQueryKey(state.userId??"pending",businessId,"rental-detail",`${workspace?.membershipRole}:${bookingId}`),
    queryFn:({signal})=>mobileRentalDetail(businessId,"booking",bookingId,false,signal),enabled:allowed&&!!state.userId,retry:false,staleTime:0,refetchOnMount:"always"});
  const back=<Pressable accessibilityRole="button" onPress={()=>router.canGoBack()?router.back():router.replace("/")} style={s.back}><Text style={s.link}>‹ Back</Text></Pressable>;
  const open=(url:string)=>void Linking.openURL(url).catch(()=>Alert.alert("Unable to open link"));
  if(!allowed)return <SafeAreaView style={s.safe}><Screen>{back}<ErrorState message="Booking access is unavailable." onRetry={()=>router.back()}/></Screen></SafeAreaView>;
  if(detail.isLoading||detail.isFetching||!detail.isFetchedAfterMount)return <SafeAreaView style={s.safe}><LoadingState/></SafeAreaView>;
  if(detail.isError||!detail.data)return <SafeAreaView style={s.safe}><Screen>{back}<ErrorState message="Booking unavailable or access has changed." onRetry={()=>void detail.refetch()}/></Screen></SafeAreaView>;
  const d=detail.data, next=nextRentalAction(d.status,d.operations);
  return <SafeAreaView style={s.safe}><Screen>{back}<RentalWorkspace detail={d} assigned={false} onAssign={d.jobId?type=>setAssignment({jobId:d.jobId!,target:type}):undefined} onContact={open} onMap={address=>open(`https://maps.google.com/?q=${encodeURIComponent(address)}`)}/>
    {process.env.EXPO_PUBLIC_JIRA136_NATIVE_EDITOR_ENABLED==="true"&&d.status==="confirmed"&&["owner","admin"].includes(workspace!.membershipRole)?<Pressable accessibilityRole="button" onPress={()=>router.push({pathname:"/(office)/bookings/[businessId]/[bookingId]/amend",params:{businessId,bookingId}} as never)} style={s.back}><Text style={s.link}>Edit rental items</Text></Pressable>:null}
    {!d.jobId?<Text style={s.link}>No linked job is available for this booking.</Text>:null}</Screen>
    <TechnicianAssignmentSheet entry={assignment} businessId={businessId} userId={state.userId??"pending"} onClose={()=>setAssignment(null)}/>
    {d.jobId?<RentalPrimaryAction label={next?.label??"Open linked job"} onPress={()=>router.push({pathname:"/(protected)/jobs/[businessId]/[jobId]",params:{businessId,jobId:d.jobId!}} as never)}/>:null}</SafeAreaView>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({safe:{flex:1,backgroundColor:c.background},back:{minHeight:44,justifyContent:"center",alignSelf:"flex-start"},link:{fontSize:16,fontWeight:"700",color:c.blue}}));
