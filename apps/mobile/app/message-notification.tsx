import {useEffect,useState} from "react";
import {SafeAreaView} from "react-native";
import {useRouter} from "expo-router";
import {useQueryClient} from "@tanstack/react-query";
import {supabase} from "../lib/supabase";
import {mobileMe,MobileApiError} from "../lib/api";
import {readPendingMessage,clearPendingMessage,messageAccountAllowed} from "../lib/messageNotification";
import {canMessage,canUseExperience} from "../lib/destinations";
import {preferences} from "../lib/preferences";
import {clearForWorkspaceChange} from "../lib/queryState";
import {clearBookingDraftForWorkspace} from "../lib/bookingDraft";
import {deactivateIncomingMessageNotifications} from "../lib/deviceNotifications";
import {Screen,LoadingState,ErrorState} from "../components/mobile-ui";
import {ButtonAction} from "../components/foundation-ui";
export default function MessageNotification(){
 const router=useRouter(),client=useQueryClient(),[error,setError]=useState<string>(),[retry,setRetry]=useState(0);
 useEffect(()=>{
  let live=true;
  const run=async()=>{
   const pending=await readPendingMessage(),{data:{session}}=await supabase.auth.getSession();
   if(!live)return;
   if(!pending){setError("This conversation is no longer available.");return;}
   if(!session){router.replace("/");return;}
   if(!messageAccountAllowed(pending,session.user.id)){await clearPendingMessage();setError("This conversation is unavailable for this account.");return;}
   try{
    const me=await mobileMe(),workspace=me.workspaces.find(w=>w.id===pending.target.businessId);
    if(!workspace||!canMessage(workspace)){await clearPendingMessage();if(live)setError("This conversation is unavailable or your access has changed.");return;}
    if(!live)return;
    const previous=await preferences.workspace(),experience=await preferences.experience();
    if(previous!==workspace.id){
     if(previous){clearBookingDraftForWorkspace(previous);void deactivateIncomingMessageNotifications([previous]).catch(()=>undefined);}
     clearBookingDraftForWorkspace(workspace.id);
    }
    clearForWorkspaceChange(client);
    await preferences.setWorkspace(workspace.id);
    if(canUseExperience(workspace,"office")&&experience!=="technician")await preferences.setExperience("office");
    else if(canUseExperience(workspace,"technician"))await preferences.setExperience("technician");
    await clearPendingMessage();
    if(live)router.replace({pathname:"/messages/[businessId]",params:pending.target} as never);
   }catch(e){
    if(!live)return;
    if(e instanceof MobileApiError&&e.status===401){await supabase.auth.signOut({scope:"local"});router.replace("/");}
    else setError("Unable to open this conversation. Check your connection and try again.");
   }
  };
  void run().catch(()=>{if(live)setError("Unable to open this conversation.");});
  return()=>{live=false;};
 },[retry,router,client]);
 return <SafeAreaView style={{flex:1}}><Screen>{error?<><ErrorState message={error} onRetry={()=>{setError(undefined);setRetry(n=>n+1);}}/><ButtonAction label="Return to workspaces" secondary onPress={()=>{void clearPendingMessage();router.replace("/");}}/></>:<LoadingState/>}</Screen></SafeAreaView>;
}
