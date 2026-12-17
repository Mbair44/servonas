import {StyleSheet} from "react-native";
import {createThemedStyles} from "../components/theme-provider";
import {bookingDestination} from "@servonas/shared";
import {useEffect,useState} from "react";
import {SafeAreaView,Pressable,Text} from "react-native";
import {useRouter} from "expo-router";
import {useQueryClient} from "@tanstack/react-query";
import {readPendingBooking,clearPendingBooking,pendingAccountAllowed} from "../lib/bookingNotification";
import {supabase} from "../lib/supabase";
import {mobileMe,mobileBookingNotice,MobileApiError} from "../lib/api";
import {clearBookingDraftForWorkspace} from "../lib/bookingDraft";
import {preferences} from "../lib/preferences";
import {clearForWorkspaceChange} from "../lib/queryState";
import {deactivateIncomingMessageNotifications} from "../lib/deviceNotifications";
import {Screen,LoadingState,ErrorState} from "../components/mobile-ui";
export default function BookingNotification(){
 const styles=useStyles();

 const router=useRouter(),client=useQueryClient();
 const [error,setError]=useState<string>(),[retry,setRetry]=useState(0);
 useEffect(()=>{
  let active=true;
  const run=async()=>{
   const pending=await readPendingBooking();
   if(!active)return;
   if(!pending){setError("This notification is no longer available.");return;}
   const {data:{session}}=await supabase.auth.getSession();
   if(!active)return;
   if(!session){router.replace("/");return;}
   if(!pendingAccountAllowed(pending,session.user.id)){await clearPendingBooking();if(active)setError("This booking is unavailable for this account.");return;}
   try{
    const t=pending.target,me=await mobileMe();
    const destination=bookingDestination(t,me.workspaces);
    if(!destination)throw new MobileApiError(403,"Workspace unavailable.");
    const {kind,id}=destination;
    const detail=await mobileBookingNotice(t.businessId,kind,id);
    if(!active)return;
    const previous=await preferences.workspace();
    if(previous!==t.businessId){
     if(previous){clearBookingDraftForWorkspace(previous);await deactivateIncomingMessageNotifications([previous]);}
     clearBookingDraftForWorkspace(t.businessId);
     await preferences.setWorkspace(t.businessId);
    }
    // Discard cached financial data even when the workspace did not change.
    clearForWorkspaceChange(client);
    await preferences.setExperience("office");
    await clearPendingBooking();
    if(!active)return;
    if(detail.kind==="service")router.replace({pathname:"/jobs/[businessId]/[jobId]",params:{businessId:t.businessId,jobId:id}});
    else router.replace({pathname:"/rental-notice/[businessId]/[bookingId]" as never,params:{businessId:t.businessId,bookingId:id}} as never);
   }catch(e){
    if(!active)return;
    if(e instanceof MobileApiError&&e.status===401){
     // Keep the destination bound to this account across reauthentication.
     await supabase.auth.signOut({scope:"local"});router.replace("/");return;
    }
    if(e instanceof MobileApiError&&[403,404].includes(e.status)){await clearPendingBooking();setError("This booking is unavailable or your access has changed.");}
    else setError("Unable to open this booking. Check your connection and try again.");
   }
  };
  void run().catch(()=>{if(active)setError("Unable to open this booking.");});
  return()=>{active=false;};
 },[retry,router,client]);
 return <SafeAreaView style={styles.safe}><Screen>{error?<><ErrorState message={error} onRetry={()=>{setError(undefined);setRetry(n=>n+1);}}/>
  <Pressable onPress={()=>{void clearPendingBooking();router.replace("/");}} style={styles.back}><Text style={styles.link}>Return to workspaces</Text></Pressable></>:<LoadingState/>}</Screen></SafeAreaView>;
}
const useStyles=createThemedStyles((colors)=>StyleSheet.create({safe:{flex:1,backgroundColor:colors.background},back:{padding:14},link:{color:colors.blue,fontWeight:"700" as const}}));
